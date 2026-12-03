// Balloon / ISIR (PPAP dimensional results), on the device. Tap a dimension → a balloon numbered 1, 2, 3… across the
// whole drawing (deleting one renumbers the rest); each balloon has a spec – typed once: characteristic, nominal and
// ± tolerance (or min / max), basic / reference, or a pass / fail check – and up to 5 measured values that are judged
// against it as they are typed. Export = the ballooned drawing pages followed by ISIR table pages, one PDF.
import { el, $, PL, fontkit, baseName, svgEl } from './lib.js?v=2.28.0';
import { S, checkpoint, emit, onChange, setBalloonLook, bLabel } from './state.js?v=2.28.0';
import { redrawAll, V } from './viewer.js?v=2.28.0';
import { select } from './tools.js?v=2.28.0';
import { openSheet, closeSheet, toast, deliverFile, swatches } from './ui.js?v=2.28.0';
import { icon } from './icons.js?v=2.28.0';

export const SAMPLES = 5;
const order = (a, b) => (a.free && !/^\d/.test(a.label) ? 1 : 0) - (b.free && !/^\d/.test(b.label) ? 1 : 0) || a.n - b.n || (a.free ? 1 : 0) - (b.free ? 1 : 0) || String(a.sub || a.label || '').localeCompare(String(b.sub || b.label || ''), undefined, { numeric: true });
export const balloons = () => S.pages.flatMap((e, pi) => e.objs.filter(o => o.balloon).map(o => ({ o, pi }))).sort((a, b) => order(a.o, b.o));
// keep the numbers 1…N without gaps (after a balloon is deleted or undone)
export function renumber() {
  // numbers close up (1 2 4 → 1 2 3); sub-balloons follow their number (4a → 3a); Custom balloons stay as typed
  // (a label typed in a numbered balloon's sheet only changes what it shows; it keeps its place in the numbering)
  // A balloon whose number + letter is already taken (a page was duplicated) goes to the end, after the originals.
  const seen = new Set(), keep = [], dup = [];
  S.pages.forEach((e, pi) => e.objs.forEach(o => { if (!o.balloon || o.free) return; const k = o.n + '|' + (o.sub || ''); (seen.has(k) ? dup : keep).push(o); seen.add(k); }));
  const ns = [...new Set(keep.map(o => o.n))].sort((a, b) => a - b), map = new Map(ns.map((n, i) => [n, i + 1]));
  let changed = false, next = ns.length;
  for (const o of keep) { const v = map.get(o.n); if (o.n !== v) { o.n = v; changed = true; } }
  const dmap = new Map(); for (const o of dup) { if (!dmap.has(o.n)) dmap.set(o.n, ++next); const v = dmap.get(o.n); if (o.n !== v) { o.n = v; changed = true; } }
  return changed;
}
// a deleted / undone balloon closes the gap in the numbering; the open table follows at once
let fixing = false, lastBuild = null;
export { bLabel };
onChange((kind) => {
  if (fixing || !['objs', 'all', 'pages'].includes(kind)) return;
  fixing = true;
  try {
    if (renumber()) redrawAll();
    const sh = document.querySelector('#sheet[data-kind="isir"]');
    if (sh && !sh.hidden && !sh.contains(document.activeElement?.closest?.('input') || null)) openIsir(lastBuild);
  } finally { fixing = false; }
});
const num = (v) => { const s = String(v ?? '').trim().replace(',', '.'); return s === '' || isNaN(+s) ? null : +s; };
// the limits a value must fall in (null when the spec has none to judge by)
export function limits(sp) {
  if (sp.kind === 'minmax') { const lo = num(sp.min), hi = num(sp.max); return lo == null && hi == null ? null : { lo, hi }; }
  if (sp.kind !== 'tol') return null;
  const n = num(sp.nom); if (n == null) return null;
  const p = num(sp.plus), m = num(sp.minus);
  return { lo: n - Math.abs(m ?? p ?? 0), hi: n + Math.abs(p ?? 0) };
}
// one measured value → 'pass' | 'fail' | null (not entered / not judged)
export function judge(sp, v) {
  if (sp.kind === 'attr') return v === 'OK' ? 'pass' : v === 'NG' ? 'fail' : null;
  const L = limits(sp), x = num(v); if (!L || x == null) return null;
  const e = 1e-9; return (L.lo == null || x >= L.lo - e) && (L.hi == null || x <= L.hi + e) ? 'pass' : 'fail';
}
export function result(o) {
  if (o.spec.kind === 'ref') return 'ref';
  const r = (o.actual || []).map(v => judge(o.spec, v)).filter(Boolean);
  return !r.length ? 'open' : r.includes('fail') ? 'fail' : 'pass';
}
const fmt = (v) => (v == null ? '' : String(+(+v).toFixed(6)));
export function specText(sp) {
  if (sp.kind === 'ref') return `${sp.nom || ''} ${sp.unit || ''} (basic / ref.)`.trim();
  if (sp.kind === 'attr') return 'Pass / fail check';
  if (sp.kind === 'minmax') return `${sp.min || '–'} … ${sp.max || '–'} ${sp.unit || ''}`.trim();
  const p = num(sp.plus), m = num(sp.minus);
  if (num(sp.nom) == null) return '';
  const tol = p != null && (m == null || Math.abs(m) === Math.abs(p)) ? ` ± ${fmt(Math.abs(p))}` : ` +${fmt(Math.abs(p ?? 0))} / −${fmt(Math.abs(m ?? 0))}`;
  return `${sp.nom}${p == null && m == null ? '' : tol} ${sp.unit || ''}`.trim();
}
const RES = { pass: 'PASS', fail: 'FAIL', open: '—', ref: 'REF' };

// ---------- one balloon's sheet ----------
export function openBalloon(o) {
  let saved = false;
  const touch = () => { if (!saved) { checkpoint(); saved = true; } S.dirty = true; };
  openSheet(`Balloon ${bLabel(o)}`, (b) => {
    const sp = o.spec;
    const f = (label, key, attrs = {}) => { const i = el('input', { class: 'field', value: sp[key] ?? '', 'aria-label': label, 'data-spec': key, autocomplete: 'off', ...attrs }); i.addEventListener('input', () => { touch(); sp[key] = i.value; upd(); }); return el('label', { class: 'pm-f' }, el('span', { text: label }), i); };
    const numA = { inputmode: 'decimal' };
    const desc = el('textarea', { class: 'field', rows: 2, 'aria-label': 'Characteristic', 'data-spec': 'desc', placeholder: 'e.g. Bore diameter, thread M12x1.5, flatness…' }); desc.value = sp.desc || '';
    desc.addEventListener('input', () => { touch(); sp.desc = desc.value; });
    const kinds = el('div', { class: 'seg', role: 'group', 'aria-label': 'Kind' }, ...[['tol', 'Nominal ± tol'], ['minmax', 'Min / max'], ['ref', 'Basic / ref'], ['attr', 'Pass / fail']].map(([k, l]) =>
      el('button', { type: 'button', 'data-kind': k, 'aria-pressed': String(sp.kind === k), text: l, onclick: () => { touch(); sp.kind = k; for (const x of kinds.children) x.setAttribute('aria-pressed', String(x.dataset.kind === k)); show(); upd(); } })));
    const tolBox = el('div', { class: 'pm-bates' }, f('Nominal', 'nom', numA), f('Unit', 'unit'), f('+ tolerance', 'plus', numA), f('− tolerance', 'minus', { ...numA, placeholder: 'same as +' }));
    const mmBox = el('div', { class: 'pm-bates' }, f('Minimum', 'min', numA), f('Maximum', 'max', numA), f('Unit', 'unit'));
    const refBox = el('div', { class: 'pm-bates' }, f('Value', 'nom'), f('Unit', 'unit'));
    const lim = el('p', { class: 'hint', 'data-isir': 'limits' });
    const acts = el('div', { class: 'isir-acts' });
    const show = () => { tolBox.hidden = sp.kind !== 'tol'; mmBox.hidden = sp.kind !== 'minmax'; refBox.hidden = sp.kind !== 'ref'; acts.hidden = sp.kind === 'ref'; buildActs(); };
    const buildActs = () => {
      acts.replaceChildren(el('div', { class: 'lbl', text: 'Measured' }));
      o.actual ||= [];
      for (let k = 0; k < SAMPLES; k++) {
        let ctl;
        if (sp.kind === 'attr') {
          ctl = el('select', { class: 'field', 'aria-label': `Sample ${k + 1}`, 'data-sample': k }, ...['', 'OK', 'NG'].map(v => el('option', { value: v, text: v || '–' })));
          ctl.value = o.actual[k] || '';
          ctl.addEventListener('change', () => { touch(); o.actual[k] = ctl.value; upd(); });
        } else {
          ctl = el('input', { class: 'field', inputmode: 'decimal', 'aria-label': `Sample ${k + 1}`, 'data-sample': k, value: o.actual[k] ?? '', autocomplete: 'off' });
          ctl.addEventListener('input', () => { touch(); o.actual[k] = ctl.value; upd(); });
        }
        acts.append(el('label', { class: 'isir-s' }, el('span', { text: String(k + 1) }), ctl, el('b', { class: 'isir-j', 'data-j': k })));
      }
    };
    const verdict = el('div', { class: 'isir-verdict', 'data-isir': 'verdict', role: 'status' });
    const upd = () => {
      const L = limits(sp);
      lim.textContent = sp.kind === 'ref' ? 'Basic / reference: not measured.' : sp.kind === 'attr' ? 'Each sample: OK or NG.' : L ? `Accept ${L.lo == null ? '…' : fmt(L.lo)} to ${L.hi == null ? '…' : fmt(L.hi)} ${sp.unit || ''}` : 'Type the nominal and tolerance (or min / max) to judge the values.';
      acts.querySelectorAll('[data-j]').forEach(j => { const r = judge(sp, o.actual[+j.dataset.j]); j.textContent = r ? RES[r] : ''; j.className = 'isir-j ' + (r || ''); });
      const r = result(o); verdict.textContent = `Balloon ${bLabel(o)}: ${RES[r] === '—' ? 'not measured yet' : RES[r]}`; verdict.className = 'isir-verdict ' + r;
    };
    // the balloon's look: filled disc or see-through ring, outline and number colours; kept for the next balloons
    const PRESETS = [['Red disc', { color: '#d62828', edge: '#ffffff', ink: '#ffffff' }], ['Red ring', { color: null, edge: '#d62828', ink: '#d62828' }], ['Blue ring', { color: null, edge: '#1d4ed8', ink: '#1d4ed8' }], ['Black ring', { color: null, edge: '#111111', ink: '#111111' }]];
    const COLS = ['#d62828', '#1d4ed8', '#15803d', '#111111', '#ffffff', '#f59e0b'];
    const look = el('details', { class: 'isir-look' });
    const preview = svgEl('svg', { viewBox: '0 0 30 30', width: 30, height: 30, 'aria-hidden': 'true' });
    const pc = svgEl('circle', { cx: 15, cy: 15, r: 13, 'stroke-width': 2 }, preview), pt = svgEl('text', { x: 15, y: 20, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700, 'font-family': 'Arimo' }, preview);
    const all = el('label', { class: 'chk' }, el('input', { type: 'checkbox', 'data-look': 'all' }), el('span', { text: 'Use for all balloons' }));
    const setLook = (patch) => {
      touch(); Object.assign(o, patch); setBalloonLook(o);
      if (all.firstChild.checked) for (const { o: x } of balloons()) Object.assign(x, { color: o.color, edge: o.edge, ink: o.ink });
      paintLook(); emit('objs', S.pages.find(e => e.objs.includes(o))?.key);
    };
    const paintLook = () => { pc.setAttribute('fill', o.color || 'none'); pc.setAttribute('stroke', o.edge); pt.setAttribute('fill', o.ink); pt.textContent = bLabel(o); pt.setAttribute('font-size', bLabel(o).length > 2 ? 10 : 14); };
    const row = (label, key, none) => el('div', { class: 'isir-lrow' }, el('span', { text: label }), swatches(COLS, o[key] ?? null, (c) => setLook({ [key]: c }), none));
    look.append(el('summary', {}, preview, el('span', { text: 'Balloon look' })),
      el('div', { class: 'isir-presets' }, ...PRESETS.map(([l, v]) => el('button', { type: 'button', class: 'cam-chip isir-preset', 'data-preset': l, text: l, onclick: () => { setLook(v); look.querySelectorAll('.isir-lrow').forEach(r => r.remove()); look.append(row('Fill', 'color', true), row('Outline', 'edge'), row('Number', 'ink'), all); } }))),
      row('Fill', 'color', true), row('Outline', 'edge'), row('Number', 'ink'), all);
    all.firstChild.addEventListener('change', () => { if (all.firstChild.checked) setLook({}); });
    paintLook();
    // its label: the number (3), a sub-balloon (3a), or anything you type (A1, 12-2 …); empty = back to the number
    const auto = String(o.n) + (o.sub || '');
    const lab = el('input', { class: 'field isir-label', value: o.label || '', placeholder: auto, 'aria-label': 'Balloon label', 'data-spec': 'label', autocomplete: 'off', autocapitalize: 'off', maxlength: 8 });
    lab.addEventListener('input', () => { touch(); const v = lab.value.trim(); if (v && v !== auto) o.label = v; else delete o.label; const t = $('#sheetTitle'); if (t) t.textContent = `Balloon ${bLabel(o)}`; paintLook(); upd(); emit('objs', S.pages.find(e => e.objs.includes(o))?.key); });
    const labRow = el('div', { class: 'isir-lrow' }, el('span', { text: 'Label' }), lab, el('span', { class: 'hint', text: 'e.g. 3a, A1 – empty: ' + auto }));
    b.append(labRow, el('div', { class: 'lbl', text: 'Characteristic' }), desc, kinds, tolBox, mmBox, refBox, lim, acts, verdict, look,
      el('div', { class: 'save-actions pm-acts' },
        el('button', { type: 'button', class: 'btn primary big', 'data-act': 'balloon-done', html: icon('check') + '<span>Done</span>', onclick: () => { closeSheet(); } }),
        el('button', { type: 'button', class: 'btn', 'data-act': 'isir-open', html: icon('list') + '<span>All balloons</span>', onclick: () => openIsir() })));
    show(); upd();
    if (!sp.desc) setTimeout(() => desc.focus({ preventScroll: true }), 50);
  }, { kind: 'balloon', onClose: () => {
    emit('objs', S.pages.find(e => e.objs.includes(o))?.key);
    // still ballooning: nothing stays selected, so the options show what the next tap puts down (Next / Sub / Custom)
    if (V.tool === 'balloon' && V.selected === o.id) select(null, null);
  } });
}

// ---------- the table ----------
export function openIsir(build) {
  if (build) lastBuild = build; build ||= lastBuild;
  renumber();
  S.isir ||= { part: '', rev: '', drawing: '', supplier: '', lot: '', inspector: '', equipment: '', date: new Date().toISOString().slice(0, 10) };
  openSheet('ISIR – balloons', (b) => {
    const all = balloons(), H = S.isir;
    const counts = { pass: 0, fail: 0, open: 0, ref: 0 }; for (const { o } of all) counts[result(o)]++;
    const head = el('div', { class: 'pm-bates' }, ...[['part', 'Part no.'], ['rev', 'Revision'], ['drawing', 'Drawing no.'], ['supplier', 'Supplier'], ['lot', 'PO / lot'], ['inspector', 'Inspector'], ['equipment', 'Equipment'], ['date', 'Date']].map(([k, l]) => {
      const i = el('input', { class: 'field', value: H[k] || '', 'aria-label': l, 'data-isir-h': k, autocomplete: 'off' }); i.addEventListener('input', () => { H[k] = i.value; S.dirty = true; }); return el('label', { class: 'pm-f' }, el('span', { text: l }), i);
    }));
    const list = el('div', { class: 'isir-list' });
    if (!all.length) list.append(el('p', { class: 'hint', text: 'No balloons yet. Choose Balloon, then tap each dimension on the drawing.' }));
    for (const { o, pi } of all) {
      const r = result(o);
      list.append(el('button', { type: 'button', class: 'isir-row ' + r, 'data-balloon': bLabel(o), onclick: () => openBalloon(o) },
        el('span', { class: 'isir-n', text: bLabel(o) }), el('span', { class: 'isir-d', text: `${o.spec.desc || 'Characteristic'} · ${specText(o.spec) || 'no spec yet'} · p.${pi + 1}` }), el('b', { class: 'isir-r', text: RES[r] })));
    }
    b.append(el('div', { class: 'isir-sum', 'data-isir': 'summary', text: `${all.length} balloon${all.length === 1 ? '' : 's'} · ${counts.pass} pass · ${counts.fail} fail · ${counts.open} not measured${counts.ref ? ` · ${counts.ref} reference` : ''}` }),
      list, el('div', { class: 'lbl', text: 'Report header' }), head,
      el('div', { class: 'save-actions pm-acts' }, el('button', { type: 'button', class: 'btn primary big', 'data-act': 'isir-export', html: icon('save') + '<span>Export ISIR PDF</span>', onclick: () => exportIsir(build) })));
  }, { kind: 'isir' });
}

// ---------- export: the ballooned drawing + table pages ----------
export async function tableBytes(drawingBytes) {
  const doc = await PL.PDFDocument.load(drawingBytes, { updateMetadata: false });
  doc.registerFontkit(await fontkit());
  const ttf = async (n) => new Uint8Array(await (await fetch(`fonts/${n}.ttf`)).arrayBuffer());
  const F = await doc.embedFont(await ttf('LiberationSans-Regular'), { subset: true }), FB = await doc.embedFont(await ttf('LiberationSans-Bold'), { subset: true });
  const PW = 792, PH = 612, M = 30, ink = PL.rgb(0.1, 0.1, 0.12), grey = PL.rgb(0.45, 0.45, 0.5), line = PL.rgb(0.7, 0.7, 0.74);
  const col = { pass: PL.rgb(0.1, 0.55, 0.3), fail: PL.rgb(0.78, 0.12, 0.12), open: grey, ref: grey };
  const safe = (s) => [...String(s ?? '')].map(ch => (F.getCharacterSet().includes(ch.codePointAt(0)) ? ch : '?')).join('');
  const fit = (s, f, size, w) => { s = safe(s); if (f.widthOfTextAtSize(s, size) <= w) return s; while (s && f.widthOfTextAtSize(s + '…', size) > w) s = s.slice(0, -1); return s + '…'; };
  const all = balloons(), H = S.isir || {};
  const counts = { pass: 0, fail: 0, open: 0, ref: 0 }; for (const { o } of all) counts[result(o)]++;
  const cols = [['No.', 30], ['Characteristic', 170], ['Specification', 130], ['Min', 48], ['Max', 48], ...Array.from({ length: SAMPLES }, (_, k) => [`#${k + 1}`, 46]), ['Result', 56], ['Page', 32]];
  const rowH = 18, perPage = Math.floor((PH - 2 * M - 120) / rowH);
  const pages = Math.max(1, Math.ceil(all.length / perPage));
  for (let pg = 0; pg < pages; pg++) {
    const p = doc.addPage([PW, PH]); let y = PH - M;
    p.drawText('Dimensional results (ISIR)', { x: M, y: y - 16, size: 16, font: FB, color: ink });
    p.drawText(`Page ${pg + 1} of ${pages}`, { x: PW - M - 70, y: y - 14, size: 9, font: F, color: grey });
    y -= 30;
    const hf = [['Part no.', H.part], ['Revision', H.rev], ['Drawing no.', H.drawing], ['Supplier', H.supplier], ['PO / lot', H.lot], ['Inspector', H.inspector], ['Equipment', H.equipment], ['Date', H.date]];
    hf.forEach(([k, v], i) => { const x = M + (i % 4) * ((PW - 2 * M) / 4), yy = y - Math.floor(i / 4) * 16; p.drawText(k + ':', { x, y: yy - 10, size: 8.5, font: F, color: grey }); p.drawText(fit(v || '—', FB, 9.5, (PW - 2 * M) / 4 - 60), { x: x + 56, y: yy - 10, size: 9.5, font: FB, color: ink }); });
    y -= 40;
    p.drawText(safe(`${all.length} characteristics · ${counts.pass} pass · ${counts.fail} fail · ${counts.open} not measured${counts.ref ? ` · ${counts.ref} reference` : ''}`), { x: M, y: y - 10, size: 10, font: FB, color: counts.fail ? col.fail : ink });
    y -= 26;
    let x = M; for (const [h, w] of cols) { p.drawText(h, { x: x + 3, y: y - 12, size: 8.5, font: FB, color: ink }); x += w; }
    p.drawLine({ start: { x: M, y: y - 16 }, end: { x: PW - M, y: y - 16 }, thickness: 0.8, color: ink }); y -= 16;
    for (const { o, pi } of all.slice(pg * perPage, (pg + 1) * perPage)) {
      const L = limits(o.spec), r = result(o);
      const cells = [bLabel(o), o.spec.desc || '', specText(o.spec), L?.lo == null ? '' : fmt(L.lo), L?.hi == null ? '' : fmt(L.hi), ...Array.from({ length: SAMPLES }, (_, k) => o.spec.kind === 'ref' ? '' : (o.actual?.[k] ?? '')), RES[r], String(pi + 1)];
      x = M;
      cells.forEach((c, k) => {
        const w = cols[k][1], j = k >= 5 && k < 5 + SAMPLES ? judge(o.spec, o.actual?.[k - 5]) : null;
        const color = k === 5 + SAMPLES ? col[r] : j === 'fail' ? col.fail : ink;
        p.drawText(fit(c, k === 5 + SAMPLES ? FB : F, 9, w - 6), { x: x + 3, y: y - 12.5, size: 9, font: k === 5 + SAMPLES || k === 0 ? FB : F, color });
        x += w;
      });
      p.drawLine({ start: { x: M, y: y - rowH }, end: { x: PW - M, y: y - rowH }, thickness: 0.4, color: line }); y -= rowH;
    }
  }
  doc.setTitle(`ISIR ${H.part || ''}`.trim()); doc.setProducer('PDF Studio');
  return doc.save();
}
async function exportIsir(build) {
  if (!balloons().length) { toast('Place at least one balloon first.', true); return; }
  closeSheet();
  const r = await build({ skipRedactConfirm: false, compress: null }); if (!r) return;
  try {
    const bytes = await tableBytes(r.bytes);
    await deliverFile(bytes, `${baseName(S.fileName || 'drawing')} - ISIR.pdf`);
  } catch (e) { toast('The ISIR PDF could not be made: ' + (e.message || e), true); }
}

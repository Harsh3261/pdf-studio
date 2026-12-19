// Two readings of one page made into one (3.5.0): the engine's words (good at clean print, its places on the page exact) and the stronger reader's
// lines (far better at blurred, dark, small and handwritten text). Where both say the same it is all but certain; where they differ the surer one is
// taken – and the word is marked as worth a look, with the other reading kept beside it.
// words: { text, confidence, bbox, li, … } in reading order · lines: the reader's { text, p, words: [{ t, x0, x1, p, m, cs }], cx, cy, w, h, t }
const bare = (s) => s.replace(/⌀/g, 'Ø').replace(/[’‘`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/µ/g, 'μ').replace(/×/g, 'x'), core = (s) => bare(s).replace(/^[.,;:()[\]"'|_-]+|[.,;:()[\]"'|_-]+$/g, '');
// what a letter reader mixes up whatever it is given
const tidy = (t) => t.replace(/(?<![\d.])(\d{1,3})\.(\d{3}\.\d{1,2})(?![\d.])/g, '$1,$2').replace(/\bIb(s|f)?\b/g, 'lb$1').replace(/(\d)[oO](?=\d)/g, '$10').replace(/(?<=\d)[lI](?=\d)/g, '1').replace(/(?<=[a-z])I(?=[a-z])/g, 'l');
// ---- the words of English (68 000, from SCOWL): they settle what only looks alike (plaie → plate, retum → return) ----
let DICT = null; export const setWords = (text) => { DICT = new Set(); let p = ''; for (const l of text.split('\n')) { if (!l) continue; p = p.slice(0, parseInt(l[0], 36)) + l.slice(1); DICT.add(p); } };
const letters = (w) => /^[\p{L}'-]{2,}$/u.test(w); export const known = (w) => { if (!DICT || !letters(w)) return false; const l = w.toLowerCase(); return DICT.has(l) || l.endsWith("'s") && DICT.has(l.slice(0, -2)) || l.includes('-') && l.split('-').every(x => x.length < 2 ? /^[a-z]$/.test(x) : DICT.has(x)); };
const ALIKE = [['m', 'rn'], ['rn', 'm'], ['d', 'cl'], ['cl', 'd'], ['w', 'vv'], ['li', 'h'], ['h', 'li'], ['ii', 'u'], ['tl', 'd'], ['ri', 'n'], ['nn', 'm']];
// a word no one knows with an unsure letter: the one word of the language that a look-alike letter makes of it
function mend(r) {
  const t = r.t, A = core(t); if (!DICT || A.length < 3 || !letters(A) || known(A) || /[A-Z].*[A-Z]/.test(A) || /^[A-Z]/.test(A) && r.p > 0.9) return null; const at = t.indexOf(A), out = new Map();
  r.cs?.forEach(([c, p, alt, q], i) => { if (p < 0.9 && alt && alt !== c && /\p{L}/u.test(alt)) { const w = t.slice(0, i) + alt + t.slice(i + 1), k = core(w); if (known(k)) out.set(w, Math.max(out.get(w) || 0, q + 0.2)); } });
  if (!out.size) for (const [a, b] of ALIKE) for (let i = A.indexOf(a); i >= 0; i = A.indexOf(a, i + 1)) { const k = A.slice(0, i) + b + A.slice(i + a.length), ps = r.cs?.slice(at + i, at + i + a.length).map(z => z[1]) || [1]; if (known(k) && Math.min(...ps) < 0.97) out.set(t.slice(0, at) + k + t.slice(at + A.length), 0.5); }
  const l = [...out].sort((a, b) => b[1] - a[1]); return l.length === 1 || l.length > 1 && l[0][1] > l[1][1] + 0.1 ? l[0][0] : null;
}
// one word, read twice → { t, c, sure, alt }
export function choose(a, ca, b, pb, mb) { // a: the engine's, ca 0–100 · b: the reader's, pb its least sure letter, mb on average (0–1)
  b = tidy(b); const A = core(a), B = core(b); if (A === B) return { t: a.length >= b.length ? a : b, c: Math.max(ca, 97), sure: true };
  if (A.toLowerCase() === B.toLowerCase() && A.length > 1) { const t = ca >= 85 && pb < 0.98 ? a : b; return { t, c: 90, sure: true, alt: t === a ? b : a }; } // (only capitals differ: Order, order)
  const num = /\d/.test(A + B), keep = (t, c, alt) => ({ t, c, sure: false, alt });
  // the marks our own look at the shapes finds and the reader takes for a letter or leaves out: Ø for 0, ° at the end, ± before a number
  if (/^[Ø⌀]/.test(A) && B.replace(/^[0OoØ]/, '') === A.slice(1)) return { t: a, c: Math.max(ca, 92), sure: true };
  if (/°$/.test(A) && A.slice(0, -1) === B.replace(/[0oO°º]$/, '') || /°$/.test(A) && A.slice(0, -1) === B) return { t: a, c: Math.max(ca, 92), sure: true };
  if (/^±/.test(A) && A.slice(1) === B.replace(/^[+tT±]/, '')) return { t: a, c: Math.max(ca, 92), sure: true };
  if (!num && letters(A) && letters(B)) { const ka = known(A), kb = known(B); if (ka !== kb) { if (ka ? ca >= 45 || pb < 0.8 : true) return { t: ka ? a : b, c: ka ? Math.max(Math.min(ca, 90), pb > 0.97 ? 72 : 88) : pb >= 0.7 ? 92 : 84, sure: ka ? pb <= 0.97 : pb >= 0.7, alt: ka ? b : a }; } }
  if (num) {
    // the same digits, a point in one only: the point was seen as ink by one of them – a point is passed over far more easily than made up
    const dA = A.replace(/[.,]/g, ''), dB = B.replace(/[.,]/g, ''); if (dA === dB) { const pA = /[.,]/.test(A), pB = /[.,]/.test(B); const n = (t) => (t.match(/[.,]/g) || []).length; if (n(A) !== n(B)) return keep(n(A) > n(B) ? a : b, 72, n(A) > n(B) ? b : a); if (pA !== pB) return keep(pA ? a : b, 72, pA ? b : a); const t = /\.\d/.test(A) && /,\d{1,2}$/.test(B) && pb < 0.9 ? a : pb >= 0.9 ? b : a; return keep(t, 72, t === a ? b : a); }
  }
  const takeA = ca >= 93 ? pb < 0.94 : ca >= 88 ? pb < 0.84 : ca >= 80 ? pb < 0.8 : ca >= 60 ? pb < 0.5 : pb < 0.3 && mb < 0.6 && ca > 40;
  if (/^0[1-9]\d*\.\d+$/.test(B) && !takeA) return keep('Ø' + B.slice(1), 74, b); // (no number is written 038.10: a Ø read as 0)
  if (!takeA && pb >= 0.97 && ca < 80 && !/^0[1-9]/.test(B)) return { t: b, c: num ? 94 : 95, sure: true, alt: a }; // (every letter sure: of 1500 such numbers on the test pages none had a wrong digit)
  return takeA ? keep(a, Math.min(ca, 70), b) : keep(b, Math.round(Math.min(num ? 78 : 86, (pb * 0.6 + mb * 0.4) * 100)), a);
}
export function fuse(words, lines) {
  let list = words.map((w) => ({ ...w })); const dead = new Set(), wide = (b) => b.x1 - b.x0;
  const good = lines.filter(L => L.text && L.words?.length && L.p >= 0.45 && /[\p{L}\p{N}]/u.test(L.text) && !(L.p < 0.7 && core(L.text).length < 3));
  // the letters' middle height in the reader's box: the box is widened all round, so the baseline is a set part of it up from its foot
  const place = (L, w) => { const c = Math.cos(L.t), s = Math.sin(L.t), at = (u, v) => [L.cx + (u - L.w / 2) * c - v * s, L.cy + (u - L.w / 2) * s + v * c], b0 = at(w.x0, L.h * 0.225), b1 = at(w.x1, L.h * 0.225), t = w.t || 'A', dn = /[gjpqy,;]/.test(t) ? 0.13 : 0, up = /[A-Z0-9bdfhklt]/.test(t) || !w.t ? 0.53 : 0.41; return { bbox: { x0: Math.min(b0[0], b1[0]), x1: Math.max(b0[0], b1[0]), y0: Math.min(b0[1], b1[1]) - L.h * up, y1: Math.max(b0[1], b1[1]) + L.h * dn }, base: [...b0, ...b1], tall: L.h * (up + dn) }; };
  const inside = (L, w) => { const x = (w.bbox.x0 + w.bbox.x1) / 2 - L.cx, y = (w.bbox.y0 + w.bbox.y1) / 2 - L.cy, c = Math.cos(L.t), s = Math.sin(L.t), u = x * c + y * s, v = y * c - x * s; return Math.abs(u) < L.w / 2 + 3 && Math.abs(v) < L.h / 2 * 0.9 ? u + L.w / 2 : null; };
  // on a page the engine reads badly its sureness is worth less: how many of the reader's clear words did it read the same?
  let same = 0, all = 0; const at = list.map(w => core(w.text).toLowerCase()), have = new Map(); at.forEach(k => have.set(k, (have.get(k) || 0) + 1)); for (const L of good) for (const r of L.words) if (r.p >= 0.94) { const k = core(r.t).toLowerCase(); if (k.length < 2) continue; all++; if (have.get(k) > 0) { have.set(k, have.get(k) - 1); same++; } }
  const off = all >= 6 ? 40 * Math.min(1, Math.max(0, (0.93 - same / all) / 0.3)) : 0; for (const w of list) { w.c0 = w.confidence; w.confidence = Math.max(1, w.confidence - off); }
  for (const L of good) for (const r of L.words) { const z = mend(r); if (z) { r.was = r.t; r.t = z; r.p = Math.max(r.p, 0.72); } }
  for (const L of good) {
    if (L.turn) { // a line written upwards: the engine reads few of them, and those in one piece
      const T = list.filter(w => !dead.has(w) && Math.abs((w.bbox.x0 + w.bbox.x1) / 2 - L.cx) < L.h * 0.7 && Math.abs((w.bbox.y0 + w.bbox.y1) / 2 - L.cy) < L.w / 2 + 3); T.forEach(w => dead.add(w));
      T.sort((a, b) => (a.bbox.y0 + a.bbox.y1 - b.bbox.y0 - b.bbox.y1) * Math.sin(L.t)); if (T.length && T.length === L.words.length && T.every((w, i) => core(w.text) && alike(core(w.text), core(L.words[i].t)))) T.forEach((w, i) => { const r = L.words[i], k = choose(w.text, w.c0, r.t, r.p, r.m); r.t = k.t; r.set = k; });
    }
    let T = L.turn ? [] : list.filter(w => !dead.has(w)).map(w => [w, inside(L, w)]).filter(x => x[1] != null).sort((a, b) => a[1] - b[1]).map(x => x[0]), upright = !L.turn, span = (w) => { const c = Math.cos(L.t), s = Math.sin(L.t), y = (w.bbox.y0 + w.bbox.y1) / 2 - L.cy, f = (x) => (x - L.cx) * c + y * s + L.w / 2; return [f(w.bbox.x0), f(w.bbox.x1)]; };
    // a line of which the engine read less than two thirds the same: its words, and their places, are no help – the reader's line as it is
    const heard = new Set(T.map(w => core(w.text).toLowerCase())), both = L.words.filter(r => heard.has(core(r.t).toLowerCase())).length;
    if (T.length && L.p >= 0.8 && both < L.words.length * 0.62) { for (const r of L.words) if (heard.has(core(r.t).toLowerCase()) && core(r.t).length > 2) r.p = Math.max(r.p, 0.97); else { const w = T.find(w => /^[Ø⌀±]|°$/.test(w.text) && choose(w.text, 90, r.t, r.p, r.m).t === w.text); if (w) r.set = { t: w.text, c: 92, sure: true }; } T.forEach(w => dead.add(w)); T = []; }
    const li0 = off >= 12 ? null : T[0]?.li, li = li0 || { own: true, baseline: null }, fresh = [];
    if (!li0) { const a = place(L, { x0: 0, x1: L.w }).base; li.baseline = { x0: a[0], y0: a[1], x1: a[2], y1: a[3] }; li.bbox = { x0: a[0], y0: a[1] - L.h * 0.5, x1: a[2], y1: a[3] }; }
    if (off >= 12) for (const w of T) w.li = li; // (the engine's own lines are no better than its words here)
    // which of them stand at the same place
    const R = L.words.map(r => ({ r, ts: [] })), over = (a, b) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]), tie = new Map();
    for (const w of T) { const q = span(w); for (const x of R) { const o = over(q, [x.r.x0, x.r.x1]); if (o > 0.4 * Math.min(q[1] - q[0], x.r.x1 - x.r.x0)) { x.ts.push(w); tie.set(w, [...(tie.get(w) || []), x]); } } }
    const done = new Set();
    for (const x of R) {
      if (done.has(x)) continue; const { r, ts } = x; done.add(x);
      const make = (t, c, extra) => { const p = place(L, r); return { text: t, confidence: c, bbox: p.bbox, base: p.base, tall: p.tall, li, ...extra }; };
      if (!ts.length) { if (r.m >= 0.6 && r.p >= 0.25 || r.m >= 0.8) { if (r.set) { fresh.push(make(r.set.t, r.set.c, { two: r.set.sure, alt: r.set.alt })); continue; } const t = tidy(r.t), clear = r.p >= 0.97 && !/^0[1-9]/.test(t), c = Math.round(Math.min(/\d/.test(t) ? (clear ? 94 : 84) : clear ? 95 : 92, (r.p * 0.6 + r.m * 0.4) * 100)); if (/[\p{L}\p{N}]/u.test(t) || upright && T.length) { const w = make(known(core(t)) ? t : /^0[1-9]\d*\.\d+$/.test(t) ? 'Ø' + t.slice(1) : t, known(core(t)) && r.p > 0.8 ? Math.max(c, 93) : c, { two: clear || !/\d/.test(t) && r.p >= 0.93 && (known(core(t)) || r.m > 0.985), alt: r.was }); fresh.push(w); } } continue; }
      const many = ts.length === 1 ? tie.get(ts[0]) : [x];
      if (ts.length === 1 && many.length > 1) { // the engine ran several words together
        const w = ts[0], joined = many.map(z => z.r.t).join(''); many.forEach(z => done.add(z)); if (many.some(z => z.ts.length > 1)) { /* a tangle: the reader's words */ }
        const same = core(joined) === core(w.text), ok = Math.min(...many.map(z => z.r.p)); if (!same && choose(w.text, w.confidence, joined, ok, Math.min(...many.map(z => z.r.m))).t === w.text && w.confidence >= 80) { w.two = false; w.alt = many.map(z => z.r.t).join(' '); w.confidence = Math.min(w.confidence, 72); continue; }
        const at = list.indexOf(w), q = span(w); dead.add(w); const part = many.map(z => ({ text: tidy(z.r.t), confidence: Math.round(same ? 95 : Math.min(84, (z.r.p * 0.6 + z.r.m * 0.4) * 100)), bbox: { x0: w.bbox.x0 + wide(w.bbox) * Math.max(0, (z.r.x0 - q[0]) / (q[1] - q[0])), x1: w.bbox.x0 + wide(w.bbox) * Math.min(1, (z.r.x1 - q[0]) / (q[1] - q[0])), y0: w.bbox.y0, y1: w.bbox.y1 }, li: w.li, two: same })); list.splice(at + 1, 0, ...part); continue;
      }
      if (ts.length > 1) { // it broke one word up
        const joined = ts.map(w => w.text).join(''), cmin = Math.min(...ts.map(w => w.confidence)), k = choose(joined, cmin, r.t, r.p, r.m), gap = Math.max(...ts.slice(1).map((w, i) => w.bbox.x0 - ts[i].bbox.x1)), hh = ts[0].bbox.y1 - ts[0].bbox.y0;
        if (core(joined) === core(r.t) && gap > hh * 0.45) { ts.forEach(w => { w.confidence = Math.max(w.confidence, 92); w.two = true; }); continue; } // (clearly apart on the page: left so)
        const w = ts[0]; w.text = k.t === joined ? joined : k.t; w.confidence = k.c; w.two = k.sure; w.alt = k.alt; w.symbols = null; w.bbox = { x0: w.bbox.x0, x1: Math.max(...ts.map(q => q.bbox.x1)), y0: Math.min(...ts.map(q => q.bbox.y0)), y1: Math.max(...ts.map(q => q.bbox.y1)) }; ts.slice(1).forEach(q => dead.add(q)); continue;
      }
      const w = ts[0], k = choose(w.text, w.confidence, r.t, r.p, r.m), tall = w.bbox.y1 - w.bbox.y0; w.two = k.sure; w.alt = k.alt; w.confidence = k.c; if (k.t !== w.text) { w.text = k.t; w.symbols = null; }
      if (tall < L.h * 0.22 || tall > L.h * 1.25) w.bbox = { ...place(L, r).bbox, x0: w.bbox.x0, x1: w.bbox.x1 }; // (a box around half of the letters, or two lines)
    }
    for (const w of T) if (!dead.has(w) && !tie.has(w)) { if (w.confidence < 80 || !/[\p{L}\p{N}]{2}/u.test(w.text) && !/\d/.test(w.text)) dead.add(w); else { w.two = false; w.confidence = Math.min(w.confidence, 74); } }
    // words only the reader saw: into their line, in their place
    if (fresh.length) {
      const mine = list.filter(w => w.li === li && !dead.has(w));
      if (mine.length) for (const f of fresh) { const after = list.filter(w => w.li === li && !dead.has(w) && w.bbox.x0 < f.bbox.x0).pop(); list.splice(after ? list.indexOf(after) + 1 : list.indexOf(list.find(w => w.li === li)), 0, f); }
      else { // a line of its own: after the last line that ends above it and stands over or beside it
        let at = list.length; const y = (L.cy), x0 = L.cx - L.w / 2, x1 = L.cx + L.w / 2; for (let i = 0; i < list.length; i++) { const b = list[i].bbox; if ((b.y0 + b.y1) / 2 > y + L.h * 0.4 && b.x0 < x1 && b.x1 > x0) { at = i; while (at > 0 && list[at - 1].li === list[at].li) at--; break; } if (Math.abs((b.y0 + b.y1) / 2 - y) < L.h * 0.4 && b.x0 > x1) { at = i; while (at > 0 && list[at - 1].li === list[at].li) at--; break; } }
        list.splice(at, 0, ...fresh);
      }
    }
  }
  // what the engine alone saw, away from every line the reader found: kept when it was sure
  const inAny = (w) => good.some(L => inside(L, w) != null); list = list.filter(w => !dead.has(w) && (w.two !== undefined || inAny(w) || w.c0 >= 62 && (off < 12 || known(core(w.text)) && w.c0 > 80)));
  for (const w of list) if (w.two === undefined) { w.two = false; w.confidence = Math.min(w.confidence, 80); }
  // the same word twice at one place (each engine's own bit of it): the surer one stays
  const twice = new Set(), by = [...list].sort((a, b) => a.bbox.x0 - b.bbox.x0); for (let i = 0; i < by.length; i++) for (let j = i + 1; j < by.length && by[j].bbox.x0 < by[i].bbox.x1; j++) { const a = by[i], b = by[j]; if (twice.has(a) || twice.has(b)) continue; const w = Math.min(a.bbox.x1, b.bbox.x1) - Math.max(a.bbox.x0, b.bbox.x0), h = Math.min(a.bbox.y1, b.bbox.y1) - Math.max(a.bbox.y0, b.bbox.y0); if (w <= 0 || h <= 0 || !alike(core(a.text), core(b.text))) continue; const A = (q) => wide(q.bbox) * (q.bbox.y1 - q.bbox.y0); if (w * h > (a.bbox.y1 - a.bbox.y0 > wide(a.bbox) * 1.5 && a.text.length > 2 ? 0.3 : 0.6) * Math.min(A(a), A(b))) twice.add((a.two ? 100 : 0) + a.confidence >= (b.two ? 100 : 0) + b.confidence ? b : a); }
  list = list.filter(w => !twice.has(w));
  // a page the engine read badly: its order of the lines is as poor – top to bottom, left to right (not where two columns of sentences stand side by side)
  if (off >= 12) {
    const g = new Map(); for (const w of list) { if (!g.has(w.li)) g.set(w.li, []); g.get(w.li).push(w); }
    const L = [...g.values()].map(ws => ({ ws, x: Math.min(...ws.map(w => w.bbox.x0)), y: ws.reduce((s, w) => s + (w.bbox.y0 + w.bbox.y1) / 2, 0) / ws.length, h: med(ws.map(w => w.bbox.y1 - w.bbox.y0)), n: ws.reduce((s, w) => s + w.text.length, 0) })).sort((a, b) => a.y - b.y), rows = [];
    for (const l of L) { const r = rows[rows.length - 1]; if (r && Math.abs(l.y - r.y) < Math.max(l.h, r.h) * 0.8) r.l.push(l); else rows.push({ y: l.y, h: l.h, l: [l] }); }
    if (rows.filter(r => r.l.filter(l => l.n > 24).length > 1).length < rows.length * 0.25) list = rows.flatMap(r => r.l.sort((a, b) => a.x - b.x).flatMap(l => l.ws.sort((a, b) => a.bbox.x0 - b.bbox.x0)));
  }
  return list;
}
const alike = (a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); if (!a || !b || a.includes(b) || b.includes(a)) return true; const g = (s) => { const o = new Set(); for (let i = 0; i < s.length - 1; i++) o.add(s.slice(i, i + 2)); return o; }, A = g(a), B = g(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n >= 0.4 * Math.min(A.size, B.size); };
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
// Text set in columns (3.8.0): read down one column, then down the next. The lines had come out joined across a narrow gap (“… always be recorded on | in your account …”).
// Only running text: both sides of the gap are rows of words that fill their column – the cells of a table and the parts of a form stay side by side. y grows upwards.
export function columns(words) {
  const W = words.map((w, i) => ({ w, i, x0: Math.min(w.a[0], w.b[0]), x1: Math.max(w.a[0], w.b[0]), y: (w.a[1] + w.b[1]) / 2 + w.h * 0.3, h: w.h })); if (W.length < 60) return false;
  if (words.reduce((s, w) => s + (Math.abs(w.b[0] - w.a[0]) >= Math.abs(w.b[1] - w.a[1]) || w.t.length < 3 ? 1 : 0), 0) < words.length * 0.9) return false;
  const rowsOf = (q) => { const r = []; for (const w of [...q].sort((a, b) => b.y - a.y)) { let at = null; for (let i = r.length - 1; i >= 0 && i > r.length - 4; i--) if (Math.abs(r[i].y - w.y) < Math.min(r[i].h, w.h) * 0.55) { at = r[i]; break; } if (at) { at.q.push(w); at.y += (w.y - at.y) / at.q.length; } else r.push({ y: w.y, h: w.h, q: [w] }); } for (const l of r) l.q.sort((a, b) => a.x0 - b.x0); return r; };
  // running text: rows of some length, most of them near the full width, words close together
  const prose = (q) => { const r = rowsOf(q); if (r.length < 6) return false; const x0 = Math.min(...q.map(w => w.x0)), x1 = Math.max(...q.map(w => w.x1)), chars = (l) => l.q.reduce((s, w) => s + w.w.t.length, 0), full = r.filter(l => l.q[l.q.length - 1].x1 - l.q[0].x0 > (x1 - x0) * 0.62 && chars(l) >= 14).length, some = r.filter(l => chars(l) >= 12 && l.q.length > 2).length, gaps = []; for (const l of r) for (let i = 1; i < l.q.length; i++) gaps.push((l.q[i].x0 - l.q[i - 1].x1) / l.h); gaps.sort((a, b) => a - b); return full >= r.length * 0.3 && some >= r.length * 0.6 && gaps.length && gaps[Math.floor(gaps.length * 0.9)] < 1.7; };
  const split = (q, deep) => {
    if (q.length < 50 || deep > 4) return null; const X0 = Math.min(...q.map(w => w.x0)), X1 = Math.max(...q.map(w => w.x1)), wide = X1 - X0, hm = med(q.map(w => w.h)), n = Math.max(40, Math.ceil(wide / (hm * 0.25))), c = new Uint16Array(n + 1), cell = wide / n; for (const w of q) for (let i = Math.max(0, Math.floor((w.x0 - X0) / cell)); i <= Math.min(n, Math.floor((w.x1 - X0) / cell)); i++) c[i]++;
    const R0 = rowsOf(q), rows = R0.length, pd = R0.slice(1).map((r, i) => R0[i].y - r.y).sort((a, b) => a - b), pitch = Math.max(hm * 1.1, pd[pd.length >> 1] || 0), most = Math.max(1, rows * 0.03), gaps = []; for (let i = Math.floor(n * 0.12); i < n * 0.88;) { if (c[i] > most) { i++; continue; } let j = i; while (j < n && c[j] <= most) j++; gaps.push({ x: X0 + (i + j) / 2 * cell, w: (j - i) * cell }); i = j; }
    let best = null; for (const g of gaps) { if (g.w < hm * 0.8) continue; const beside = (y, up) => { let l = 0, r = 0; for (const w of q) { const d = (w.y - y) * up; if (d < hm * 0.6 || d > pitch * 1.75) continue; if (w.x1 <= g.x) l++; else if (w.x0 >= g.x) r++; } return l > 1 && r > 1; };
      // (a word over the gap with rows of both columns close above and below it is two words read as one, not a heading over both)
      const over = q.filter(w => w.x0 < g.x && w.x1 > g.x && !(beside(w.y, 1) && beside(w.y, -1))).map(w => w.y).sort((a, b) => b - a), ys = [1e9, ...over, -1e9]; let top = 0, bot = 0, cnt = 0; for (let i = 1; i < ys.length; i++) { const k = q.filter(w => w.y < ys[i - 1] - hm * 0.5 && w.y > ys[i] + hm * 0.5).length; if (k > cnt) { cnt = k; top = ys[i - 1]; bot = ys[i]; } }
      if (cnt < Math.max(40, q.length * 0.3)) continue; const mid = q.filter(w => w.y < top - hm * 0.5 && w.y > bot + hm * 0.5), L = mid.filter(w => w.x1 <= g.x + 0.01 || (w.x0 + w.x1) / 2 < g.x), R = mid.filter(w => !L.includes(w)); if (L.length < 15 || R.length < 15 || !(prose(L) || split(L, deep + 1)) || !(prose(R) || split(R, deep + 1))) continue; const v = cnt * Math.min(3, g.w / hm); if (!best || v > best.v) best = { v, L, R, up: q.filter(w => w.y >= top - hm * 0.5), down: q.filter(w => w.y <= bot + hm * 0.5) }; }
    return best;
  };
  const out = []; let cut = 0; const walk = (q, deep) => { if (!q.length) return; const s = split(q, deep); if (!s) { out.push(q); return; } cut++; walk(s.up, deep + 1); walk(s.L, deep + 1); walk(s.R, deep + 1); walk(s.down, deep + 1); }; walk(W, 0); if (!cut) return false;
  let l = 0; const list = []; for (const q of out) for (const r of rowsOf(q)) { for (const w of r.q) { w.w.l = l; list.push(w.w); } l++; } words.splice(0, words.length, ...list); return true;
}
// A last look at the words of a page read carefully (3.6.0), all together: what a single word cannot show. words: { t, a, b (its ends on the page), h, c, l, d, alt }
// · “+1-1” is +/- 1 (no other use of it exists) · 12Months, CountyRoad: two words run together, parted where both halves are words
// · a word no dictionary has, read less than surely, is marked; little words everyone knows (of, the) are not, unless read badly
// · a number without its point in a column where the others have one (1414 under 138.6 and 173.3) is marked, the likely number beside it
export function finish(words) {
  const num = (t) => /^[±+-]?\d[\d,]*(?:\.\d+)?%?$/.test(t), dec = (t) => (/\.(\d+)/.exec(t)?.[1] || '').length;
  for (const w of words) {
    if (/^\+[1lI|]\s?-\s?\d/.test(w.t)) { w.t = w.t.replace(/^\+[1lI|]\s?-\s?/, '+/- '); }
    const m = /^(\d{1,4})([A-Z][a-z]{2,})([.,:;)]*)$/.exec(w.t) || /^(\p{Lu}\p{Ll}{2,})(\p{Lu}\p{Ll}{2,})([.,:;)]*)$/u.exec(w.t); if (m && known(m[2]) && (/^\d/.test(m[1]) || known(m[1])) && !known(m[1] + m[2])) w.t = `${m[1]} ${m[2]}${m[3]}`;
    const k = core(w.t); if (!letters(k) || k.length < 2) continue;
    if (w.d && !w.alt && known(k) && w.c >= 70) delete w.d; else if (!w.d && k.length > 3 && w.c < 93 && !known(k) && !k.split(/['’-]/).every(x => x.length < 3 || known(x))) w.d = 1;
  }
  const N = words.filter(w => num(w.t)).map(w => ({ w, x: Math.max(w.a[0], w.b[0]), x0: Math.min(w.a[0], w.b[0]), y: (w.a[1] + w.b[1]) / 2, flat: Math.abs(w.b[0] - w.a[0]) >= Math.abs(w.b[1] - w.a[1]) }));
  for (const n of N) {
    if (dec(n.w.t) || !n.flat || n.w.t.replace(/\D/g, '').length < 2) continue; const h = n.w.h, col = N.filter(o => o !== n && o.flat && Math.abs(o.w.h - h) < h * 0.5 && (Math.abs(o.x - n.x) < h * 1.2 || Math.abs(o.x + o.x0 - n.x - n.x0) < h * 1.6) && Math.abs(o.y - n.y) < h * 24 && Math.abs(o.y - n.y) > h * 0.5), with_ = col.filter(o => dec(o.w.t)); if (with_.length < 3 || with_.length < col.length * 0.6) continue;
    const ds = with_.map(o => dec(o.w.t)), d = ds.sort((a, b) => ds.filter(x => x === b).length - ds.filter(x => x === a).length)[0], raw = /^([±+-]?)(\d+)(%?)$/.exec(n.w.t); n.w.d = 1; n.w.c = Math.min(n.w.c, 70); if (raw && raw[2].length > d) { const alt = raw[1] + raw[2].slice(0, -d) + '.' + raw[2].slice(-d) + raw[3], v = (t) => Math.abs(parseFloat(t.replace(/[±,]/g, ''))), big = Math.max(...with_.map(o => v(o.w.t))); if (v(alt) <= big * 2.5) n.w.alt = alt; }
  }
  // a typeface whose a is a ring with a stem (Futura and its kind) is read with o for a, all over the page (3.8.0: “ond”, “moy”, “progrom”). One such word proves nothing;
  // many that no dictionary has, and that it has with an a, do: then each of them gets its a back where only one word is possible
  { const fixA = (t) => { const k = core(t); if (k === 'o') return 'a'; if (!/o/.test(k) || k.length < 2 || !letters(k) || known(k) && !/^(ore|moy|con|thot|hos|hove|os|ot)$/.test(k)) return null; const at = [...k].map((c, i) => c === 'o' ? i : -1).filter(i => i >= 0); if (at.length > 5) return null; const hit = new Set(); for (let m = 1; m < 1 << at.length; m++) { const s = [...k]; at.forEach((p, i) => { if (m >> i & 1) s[p] = 'a'; }); const v = s.join(''); if (known(v)) hit.add(v); } return hit.size === 1 ? [...hit][0] : null; };
    const sure = words.filter(w => /^[a-z]{3,}$/.test(core(w.t)) && !known(core(w.t)) && fixA(w.t)); if (sure.length >= 12 && sure.length > words.length * 0.012) for (const w of words) { const k = core(w.t); if (k.length < 3 && !/^(o|os|ot)$/.test(k) || !/^[A-Z]?[a-z]+$/.test(k)) continue; const v = fixA(w.t); if (!v) continue; const i = w.t.indexOf(k); w.t = w.t.slice(0, i) + v + w.t.slice(i + k.length); if (w.c >= 70) { delete w.d; delete w.alt; } } }
  if (columns(words)) return words;
  // a page lying on its side: its lines in the order they are read, not as they come across the page
  const by = new Map(); for (const w of words) { if (!by.has(w.l)) by.set(w.l, []); by.get(w.l).push(w); }
  const L = [...by.values()].map(q => { const a = q[0].a, b = q[q.length - 1].b, n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { q, a, b, ux: (b[0] - a[0]) / n, uy: (b[1] - a[1]) / n, n: q.reduce((s, w) => s + w.t.length, 0), h: q[0].h }; }), all = L.reduce((s, l) => s + l.n, 0);
  for (const way of [1, -1]) { const V = L.filter(l => l.uy * way > 0.9); if (V.reduce((s, l) => s + l.n, 0) < all * 0.65) continue; // (y grows upwards: way 1 = the text climbs)
    const at = L.map(l => { const x = (l.a[0] + l.b[0]) / 2, y = (l.a[1] + l.b[1]) / 2; return { l, v: x * way, u: (l.uy * way > 0.9 ? l.a[1] : y) * way }; }).sort((p, q) => p.v - q.v), rows = []; for (const p of at) { const r = rows[rows.length - 1]; r && p.v - r[0].v < Math.max(3, r[0].l.h * 0.6) ? r.push(p) : rows.push([p]); }
    const out = rows.flatMap(r => r.sort((p, q) => p.u - q.u)).flatMap(({ l }, i) => l.q.map(w => { w.l = i; return w; })); words.splice(0, words.length, ...out); break; }
  return words;
}

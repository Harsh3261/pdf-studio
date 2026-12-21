// Symbols (3.0.0): marks, arrows, math and technical-drawing symbols typed with a tap into whatever is being written. The drawing symbols no text font has (⌖ ⏥ ⌭ Ⓜ ↧ ⌴ ⌵ …) come from a small font
// of their own (fonts/VistaSymbols, from Noto Sans Math / Symbols, OFL): on screen through css/fonts.css, in the saved
// file through the save's font chain – so they look the same in both, in every font.
import { el } from './lib.js?v=3.11.0';
import { icon } from './icons.js?v=3.11.0';
import { SYMBOL_CHARS } from './symchars.js?v=3.11.0';
import { toast } from './ui.js?v=3.11.0';

export const GROUPS = [
  ['mark', 'Marks & arrows', [['✓', 'Check'], ['✗', 'Cross'], ['☐', 'Empty box'], ['☑', 'Checked box'], ['☒', 'Crossed box'], ['⚠', 'Warning'], ['★', 'Star'], ['•', 'Bullet'], ['→', 'Right arrow'], ['←', 'Left arrow'], ['↑', 'Up arrow'], ['↓', 'Down arrow'], ['↔', 'Both ways'], ['↕', 'Up and down'], ['⇒', 'Leads to'], ['▲', 'Triangle'], ['△', 'Open triangle'], ['▼', 'Triangle down'], ['▽', 'Open triangle down'], ['●', 'Dot'], ['■', 'Square'], ['◆', 'Diamond'], ['§', 'Section'], ['©', 'Copyright'], ['®', 'Registered'], ['™', 'Trade mark'], ['–', 'Dash'], ['…', 'Dots']]],
  ['math', 'Math & units', [['µ', 'Micro'], ['Ω', 'Ohm / omega'], ['°C', 'Degrees Celsius'], ['°F', 'Degrees Fahrenheit'], ['≤', 'Less than or equal'], ['≥', 'Greater than or equal'], ['≠', 'Not equal'], ['≈', 'About'], ['÷', 'Divided by'], ['−', 'Minus'], ['√', 'Square root'], ['∞', 'Infinity'], ['²', 'Squared'], ['³', 'Cubed'], ['Δ', 'Delta'], ['Σ', 'Sum'], ['σ', 'Sigma'], ['α', 'Alpha'], ['β', 'Beta'], ['θ', 'Theta'], ['λ', 'Lambda'], ['π', 'Pi'], ['‰', 'Per thousand'], ['x̄', 'X-bar (mean)']]],
  ['hole', 'Holes & sizes', [['⌀', 'Diameter'], ['Ø', 'Diameter (letter O with a stroke)'], ['S⌀', 'Spherical diameter'], ['R', 'Radius'], ['SR', 'Spherical radius'], ['CR', 'Controlled radius'], ['⌴', 'Counterbore / spotface'], ['⌵', 'Countersink'], ['↧', 'Depth'], ['□', 'Square'], ['⌲', 'Conical taper'], ['⌳', 'Slope'], ['±', 'Plus or minus'], ['°', 'Degree'], ['′', 'Minute / foot'], ['″', 'Second / inch'], ['×', 'Times / places'], ['½', 'One half'], ['¼', 'One quarter'], ['¾', 'Three quarters'], ['⅛', 'One eighth'], ['⅜', 'Three eighths'], ['⅝', 'Five eighths'], ['⅞', 'Seven eighths']]],
  ['gdt', 'Drawing (GD&T)', [['⌖', 'Position'], ['⟂', 'Perpendicularity'], ['∥', 'Parallelism'], ['∠', 'Angularity'], ['⏥', 'Flatness'], ['⏤', 'Straightness'], ['○', 'Circularity'], ['⌭', 'Cylindricity'], ['⌓', 'Profile of a surface'], ['⌒', 'Profile of a line'], ['↗', 'Circular runout'], ['⌰', 'Total runout'], ['◎', 'Concentricity'], ['⌯', 'Symmetry'],
    ['Ⓜ', 'Maximum material condition'], ['Ⓛ', 'Least material condition'], ['Ⓢ', 'Regardless of feature size (older drawings)'], ['Ⓟ', 'Projected tolerance zone'], ['Ⓕ', 'Free state'], ['Ⓣ', 'Tangent plane'], ['Ⓤ', 'Unequally disposed profile'], ['Ⓔ', 'Envelope requirement (ISO)']]],
];
export const isSymbol = (ch) => SYMBOL_CHARS.has(ch);

// the box being typed in (the last one, when a tap on a button took the focus)
const TYPES = 'textarea, [contenteditable="true"], input:not([type]), input[type="text"], input[type="search"]';
let last = null;
document.addEventListener('focusin', (e) => { const t = e.target; if (t.matches?.(TYPES) && !t.closest('.sym-panel') && !t.readOnly) last = t; });
const target = () => last && document.contains(last) && last.getClientRects().length ? last : null;
export function insertText(s, into = target()) {
  if (!into) return false;
  if (document.activeElement !== into) into.focus({ preventScroll: true });
  let ok = false; try { ok = document.execCommand('insertText', false, s); } catch { } // (the box's own undo keeps it as a step)
  if (!ok && into.setRangeText) { into.setRangeText(s, into.selectionStart ?? into.value.length, into.selectionEnd ?? into.value.length, 'end'); into.dispatchEvent(new Event('input', { bubbles: true })); ok = true; }
  return ok;
}
const KEY = 'pdfstudio.symbols';
const recent = () => { try { const r = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(r) ? r.filter(x => typeof x === 'string' && x.length < 4).slice(0, 10) : []; } catch { return []; } };
const remember = (s) => { try { localStorage.setItem(KEY, JSON.stringify([s, ...recent().filter(x => x !== s)].slice(0, 10))); } catch { } };
const nameOf = (s) => { for (const [, , l] of GROUPS) for (const [c, n] of l) if (c === s) return n; return s; };

let box = null, tab = 'mark', hooks = {};
export const isOpen = () => !!box;
export function close() { box?.remove(); box = null; document.querySelectorAll('[data-act="symbols"]').forEach(b => b.setAttribute('aria-pressed', 'false')); }
// hooks: hold() keeps the page's text open while a button is pressed; open() opens the chosen text when none is being typed
export function toggle(h = {}) {
  if (box) { close(); return; }
  hooks = h;
  box = el('div', { class: 'sym-panel', role: 'dialog', 'aria-label': 'Symbols' });
  for (const ev of ['pointerdown', 'mousedown']) box.addEventListener(ev, (e) => { hooks.hold?.(); if (e.type === 'mousedown') e.preventDefault(); }); // (the typing box keeps its focus, a phone its keyboard)
  const draw = () => {
    const sym = (s) => el('button', { type: 'button', class: 'sym', 'data-sym': s, title: nameOf(s), 'aria-label': nameOf(s), text: s, onclick: () => { hooks.hold?.(); if (!target()) hooks.open?.(); if (!insertText(s)) { toast('Tap where the text should go first, then choose a symbol.', true); return; } remember(s); } });
    const r = recent(), cur = GROUPS.find(g => g[0] === tab) || GROUPS[0];
    box.replaceChildren(
      el('div', { class: 'sym-head' }, el('div', { class: 'sym-tabs', role: 'group', 'aria-label': 'Kind of symbol' }, ...GROUPS.map(([k, l]) => el('button', { type: 'button', class: 'tg', 'data-symtab': k, 'aria-pressed': String(k === cur[0]), text: l, onclick: () => { tab = k; draw(); } }))),
        el('button', { type: 'button', class: 'ib sm', 'data-act': 'sym-close', 'aria-label': 'Close symbols', html: icon('close'), onclick: close })),
      ...(r.length ? [el('div', { class: 'sym-row', 'aria-label': 'Used lately' }, el('span', { class: 'sym-l', text: 'Recent' }), ...r.map(sym))] : []),
      el('div', { class: 'sym-grid' }, ...cur[2].map(([s]) => sym(s))));
  };
  draw(); document.querySelector('#app').append(box);
  document.querySelectorAll('[data-act="symbols"]').forEach(b => b.setAttribute('aria-pressed', 'true'));
}
export function button(h) {
  const b = el('button', { type: 'button', class: 'tg', 'data-act': 'symbols', 'aria-pressed': String(!!box), 'aria-label': 'Symbols', title: 'Symbols — check marks, arrows, math, units, drawing symbols', text: 'Ω Symbols', onclick: () => toggle(h) });
  for (const ev of ['pointerdown', 'mousedown']) b.addEventListener(ev, (e) => { h?.hold?.(); if (e.type === 'mousedown') e.preventDefault(); });
  return b;
}

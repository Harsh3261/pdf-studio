// Appearance: Auto (follows the phone's light/dark setting), Light or Dark. Stored on this device. index.html applies it
// before the first paint; this module switches it live and keeps Auto in step with the phone.
import { el, $ } from './lib.js?v=3.10.1';
import { icon } from './icons.js?v=3.10.1';
const KEY = 'pdfstudio.theme', mq = matchMedia('(prefers-color-scheme: light)');
export const pref = () => { try { return localStorage.getItem(KEY) || 'dark'; } catch { return 'dark'; } };
export const current = () => document.documentElement.dataset.theme;
function syncHeaderBtn() {
  const b = $('#btnTheme'); if (!b) return;
  const light = current() === 'light';
  b.innerHTML = icon(light ? 'moon' : 'sun');
  const next = light ? 'Switch to Dark mode' : 'Switch to Light mode';
  b.title = next; b.setAttribute('aria-label', next);
}
export function apply() {
  const p = pref(), light = p === 'light' || (p === 'auto' && mq.matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.content = light ? '#ffffff' : '#150d10';
  const sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (sb) sb.content = light ? 'default' : 'black-translucent';
  syncHeaderBtn();
}
export function set(p) { try { localStorage.setItem(KEY, p); } catch { } apply(); render(); }
export function toggle() { set(current() === 'light' ? 'dark' : 'light'); }
mq.addEventListener?.('change', () => { if (pref() === 'auto') apply(); });
// the foil on the start screen catches the light as the pointer moves over it, or the page scrolls
export function shine() {
  const box = $('.drop-sheet'), sc = $('#scroller'); if (!box || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const set = (v) => box.style.setProperty('--fx', Math.max(0, Math.min(100, v)).toFixed(1) + '%');
  $('#empty').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') set(e.clientX / innerWidth * 60 + e.clientY / innerHeight * 40); }, { passive: true });
  sc.addEventListener('scroll', () => { if (!$('#empty').hidden) set(30 + sc.scrollTop / 5); }, { passive: true });
}
// the switch on the start screen
export function render() {
  const box = $('#themeSw'); if (!box) return;
  const p = pref();
  box.replaceChildren(el('span', { class: 'theme-lbl', text: 'Appearance' }), el('div', { class: 'seg theme-seg', role: 'group', 'aria-label': 'Appearance' },
    ...[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => el('button', { type: 'button', 'data-theme-v': v, 'aria-pressed': String(p === v), text: l, title: v === 'auto' ? 'Follow this device’s light or dark setting' : l, onclick: () => set(v) }))));
  syncHeaderBtn();
}

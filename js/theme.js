// Appearance: Auto (follows the phone's light/dark setting), Light or Dark. Stored on this device. index.html applies it
// before the first paint; this module switches it live and keeps Auto in step with the phone.
import { el, $ } from './lib.js?v=3.0.1';
import { icon } from './icons.js?v=3.0.1';
const KEY = 'pdfstudio.theme', mq = matchMedia('(prefers-color-scheme: light)');
export const pref = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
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
  const tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.content = light ? '#ffffff' : '#16213f';
  const sb = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]'); if (sb) sb.content = light ? 'default' : 'black-translucent';
  syncHeaderBtn();
}
export function set(p) { try { if (p === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch { } apply(); render(); }
export function toggle() { set(current() === 'light' ? 'dark' : 'light'); }
mq.addEventListener?.('change', () => { if (pref() === 'auto') apply(); });
// the switch on the start screen
export function render() {
  const box = $('#themeSw'); if (!box) return;
  const p = pref();
  box.replaceChildren(el('span', { class: 'theme-lbl', text: 'Appearance' }), el('div', { class: 'seg theme-seg', role: 'group', 'aria-label': 'Appearance' },
    ...[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => el('button', { type: 'button', 'data-theme-v': v, 'aria-pressed': String(p === v), text: l, title: v === 'auto' ? 'Follow this device’s light or dark setting' : l, onclick: () => set(v) }))));
  syncHeaderBtn();
}

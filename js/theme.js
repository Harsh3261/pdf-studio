// Appearance: Auto (follows the phone's light/dark setting), Light or Dark. Stored on this device. index.html applies it
// before the first paint; this module switches it live and keeps Auto in step with the phone.
import { el, $ } from './lib.js?v=2.27.0';
const KEY = 'pdfstudio.theme', mq = matchMedia('(prefers-color-scheme: light)');
export const pref = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
export const current = () => document.documentElement.dataset.theme;
export function apply() {
  const p = pref(), light = p === 'light' || (p === 'auto' && mq.matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.content = light ? '#eceae4' : '#0e1015';
}
export function set(p) { try { if (p === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch { } apply(); render(); }
mq.addEventListener?.('change', () => { if (pref() === 'auto') apply(); });
// the switch on the start screen
export function render() {
  const box = $('#themeSw'); if (!box) return;
  const p = pref();
  box.replaceChildren(el('span', { class: 'theme-lbl', text: 'Appearance' }), el('div', { class: 'seg theme-seg', role: 'group', 'aria-label': 'Appearance' },
    ...[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => el('button', { type: 'button', 'data-theme-v': v, 'aria-pressed': String(p === v), text: l, title: v === 'auto' ? 'Follow the phone’s light / dark setting' : l, onclick: () => set(v) }))));
}

// Horizontal toolbar overflow manager: fade masks, mouse-wheel horizontal scrolling,
// ResizeObserver sync, and clickable ‹ / › navigation buttons.
import { $, $$ } from './lib.js?v=3.10.0';
import { icon } from './icons.js?v=3.10.0';

export function syncBarEdges(bar, wrap) {
  if (!bar) return;
  const more = !bar.hidden && bar.scrollWidth - bar.clientWidth > 2;
  const ml = more && bar.scrollLeft > 2;
  const mr = more && bar.scrollLeft < bar.scrollWidth - bar.clientWidth - 2;
  bar.classList.toggle('more-l', ml);
  bar.classList.toggle('more-r', mr);
  if (wrap) {
    wrap.classList.toggle('more-l', ml);
    wrap.classList.toggle('more-r', mr);
  }
}

export function attachScrollableBar(bar, wrap) {
  if (!bar) return () => { };
  const update = () => syncBarEdges(bar, wrap);
  bar.addEventListener('scroll', update, { passive: true });
  bar.addEventListener('wheel', (e) => {
    if (bar.scrollWidth <= bar.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    bar.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(update).observe(bar);
  window.addEventListener('resize', update, { passive: true });
  return update;
}

export function bindBarNavButtons() {
  for (const btn of $$('.bar-nav')) {
    btn.innerHTML = icon(btn.dataset.dir === '-1' ? 'left' : 'right');
    btn.addEventListener('pointerdown', (e) => e.preventDefault());
    btn.onclick = () => {
      const bar = $('#' + btn.dataset.scrollFor);
      if (!bar) return;
      const step = Math.max(180, Math.round(bar.clientWidth * 0.65));
      bar.scrollBy({ left: Number(btn.dataset.dir) * step, behavior: 'smooth' });
    };
  }
}

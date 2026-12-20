// The corner editor (3.1.4: one for the camera's check step, the photos taken and Adjust scan): the whole picture with four corners to
// drag onto the page's corners – a magnifier by the finger, arrow keys, “Whole picture”.
import { el, svgEl, freeCanvas } from './lib.js?v=3.10.3';
import { icon } from './icons.js?v=3.10.3';
import { toast } from './ui.js?v=3.10.3';
import { loupe, orderQuad } from './scan.js?v=3.10.3';

export const quadArea = (q) => { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
export const convex = (q) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (Math.abs(z) < 1e-9) return false; if (sg && Math.sign(z) !== sg) return false; sg = Math.sign(z); } return true; };

// canvas: the picture; quad: where the corners are now; done(quad): they were set (throws: said, stays open); closed(): put away
export function cornerEditor(host, { canvas, quad, done, closed }) {
  const W = canvas.width, H = canvas.height; let q = quad.map(pt => pt.slice());
  const kd = Math.min(1, 1200 / Math.max(W, H)), view = el('canvas', { 'aria-label': 'The whole picture – drag the four corners onto the page corners' });
  view.width = Math.round(W * kd); view.height = Math.round(H * kd); view.getContext('2d').drawImage(canvas, 0, 0, view.width, view.height);
  const svg = svgEl('svg', { class: 'cam-adj-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' }), poly = svgEl('polygon', { class: 'cam-adj-poly' }, svg);
  const stage = el('div', { class: 'cam-adj-stage' }, view, svg);
  const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  const dots = q.map((_, i) => el('button', { type: 'button', class: 'cam-adj-dot', 'data-corner': i, 'aria-label': `Move the ${names[i]} corner` }));
  stage.append(...dots);
  const top = el('div', { class: 'cam-review-top', role: 'status' });
  const place = () => {
    poly.setAttribute('points', q.map(([x, y]) => `${x},${y}`).join(' '));
    dots.forEach((d, i) => { d.style.left = (q[i][0] / W * 100) + '%'; d.style.top = (q[i][1] / H * 100) + '%'; });
    const bad = !(convex(q) && quadArea(q) > 0.02 * W * H); ok.classList.toggle('off', bad); ok.setAttribute('aria-disabled', String(bad)); top.textContent = bad ? (convex(q) ? 'Too small for a page – drag the corners apart' : 'The corners cross over – put each on its own corner of the page') : 'Drag the corners onto the page’s corners'; top.classList.toggle('bad', bad);
  };
  const toImg = (e) => { const r = view.getBoundingClientRect(); return [Math.min(W, Math.max(0, (e.clientX - r.left) / r.width * W)), Math.min(H, Math.max(0, (e.clientY - r.top) / r.height * H))]; };
  const lp = loupe(canvas); // (the corner seen up close while it is dragged)
  dots.forEach((d, i) => {
    let drag = null;
    const lens = (e) => lp.show(q[i][0], q[i][1], e.clientX, e.clientY, W / view.getBoundingClientRect().width);
    d.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { d.setPointerCapture(e.pointerId); } catch { } const [x, y] = toImg(e); drag = { dx: q[i][0] - x, dy: q[i][1] - y }; d.classList.add('drag'); lens(e); });
    d.addEventListener('pointermove', (e) => { if (!drag) return; const [x, y] = toImg(e); q[i] = [Math.min(W, Math.max(0, x + drag.dx)), Math.min(H, Math.max(0, y + drag.dy))]; place(); lens(e); });
    const up = () => { drag = null; d.classList.remove('drag'); lp.hide(); }; d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
    d.addEventListener('keydown', (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!m) return; e.preventDefault(); e.stopPropagation(); const st = (e.shiftKey ? 20 : 4) / kd; q[i] = [Math.min(W, Math.max(0, q[i][0] + m[0] * st)), Math.min(H, Math.max(0, q[i][1] + m[1] * st))]; place(); });
  });
  const close = () => { ro.disconnect(); freeCanvas(view); pane.remove(); lp.remove(); closed?.(); };
  const ok = el('button', { type: 'button', class: 'cam-keep', 'data-act': 'cam-adjust-apply', html: icon('check') + '<span>Straighten</span>', onclick: () => {
    if (ok.classList.contains('off')) { toast('Those corners don’t make a page – move them onto the page’s corners.', true); return; }
    try { const qq = orderQuad(q.map(pt => pt.slice())); close(); done(qq); } catch (e) { toast('The page could not be straightened: ' + (e.message || e), true); }
  } });
  const pane = el('div', { class: 'cam-adjust', role: 'group', 'aria-label': 'Adjust the corners' },
    top, stage,
    el('div', { class: 'cam-row cam-review-acts' },
      el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'cam-adjust-reset', text: 'Whole picture', onclick: () => { q = [[0, 0], [W, 0], [W, H], [0, H]]; place(); } }),
      el('button', { type: 'button', class: 'cam-chip big', 'data-act': 'cam-adjust-cancel', text: 'Cancel', onclick: close }), ok));
  host.append(pane); place();
  // keep the picture inside the pane at its own shape
  const fit = () => { const r = pane.getBoundingClientRect(), avail = [r.width - 8, r.height - 150], s = Math.min(avail[0] / W, avail[1] / H); stage.style.width = Math.max(100, W * s) + 'px'; stage.style.height = Math.max(100, H * s) + 'px'; };
  fit(); const ro = new ResizeObserver(fit); ro.observe(pane);
  dots[0].focus({ preventScroll: true });
  return { close };
}

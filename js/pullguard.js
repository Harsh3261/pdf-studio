// Pulling the screen down reloads the page in a phone's browser (3.2.0): with a document, the camera or a panel open that is nearly always
// a slip – a drag on the tools, a page already at its top – and the work went with it. Such a pull does nothing here; everything
// that can scroll still scrolls.
const scrolls = (n) => { if (n.scrollHeight <= n.clientHeight + 1) return false; const o = getComputedStyle(n).overflowY; return o === 'auto' || o === 'scroll'; };
// something under the finger that still has room to go up
export function roomAbove(el) { for (let n = el; n && n !== document.body && n.nodeType === 1; n = n.parentElement) if (n.scrollTop > 0 && scrolls(n)) return true; return false; }
export function guardPull(working) {
  let g = null;
  document.addEventListener('touchstart', (e) => { const t = e.touches[0]; g = e.touches.length === 1 && working() ? { x: t.clientX, y: t.clientY, typing: !!e.target.closest?.('input, textarea, select, [contenteditable]'), room: roomAbove(e.target) } : null; }, { passive: true, capture: true });
  document.addEventListener('touchmove', (e) => {
    if (!g || g.typing || g.room || e.touches.length !== 1) return; const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (dy > 0 && dy >= Math.abs(dx)) { if (e.cancelable) e.preventDefault(); } else if (dy < -6 || Math.abs(dx) > 12) g = null; // (up or sideways: an ordinary scroll)
  }, { passive: false, capture: true });
}

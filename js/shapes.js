// Geometry shared by the on-screen SVG renderer and the PDF writer, so both draw the same thing.
// Paths are arrays of commands in PDF user space: ['M',x,y] ['L',x,y] ['C',x1,y1,x2,y2,x,y] ['Z'].

export function inkPath(pts) {
  const p = [];
  if (pts.length < 4) { if (pts.length === 2) { p.push(['M', pts[0], pts[1]], ['L', pts[0] + 0.01, pts[1]]); } return p; }
  p.push(['M', pts[0], pts[1]]);
  if (pts.length === 4) { p.push(['L', pts[2], pts[3]]); return p; }
  // quadratic smoothing through midpoints, expressed as cubic for PDF
  let px = pts[0], py = pts[1];
  for (let i = 2; i < pts.length - 2; i += 2) {
    const cx = pts[i], cy = pts[i + 1];
    const mx = (cx + pts[i + 2]) / 2, my = (cy + pts[i + 3]) / 2;
    p.push(['C', px + 2 / 3 * (cx - px), py + 2 / 3 * (cy - py), mx + 2 / 3 * (cx - mx), my + 2 / 3 * (cy - my), mx, my]);
    px = mx; py = my;
  }
  p.push(['L', pts[pts.length - 2], pts[pts.length - 1]]);
  return p;
}
export function rectPath(r) { return [['M', r[0], r[1]], ['L', r[2], r[1]], ['L', r[2], r[3]], ['L', r[0], r[3]], ['Z']]; }
export function roundRectPath(r, rad) {
  const [x1, y1, x2, y2] = r;
  rad = Math.min(rad, (x2 - x1) / 2, (y2 - y1) / 2);
  const k = 0.5523 * rad;
  return [['M', x1 + rad, y1], ['L', x2 - rad, y1], ['C', x2 - rad + k, y1, x2, y1 + rad - k, x2, y1 + rad], ['L', x2, y2 - rad],
  ['C', x2, y2 - rad + k, x2 - rad + k, y2, x2 - rad, y2], ['L', x1 + rad, y2], ['C', x1 + rad - k, y2, x1, y2 - rad + k, x1, y2 - rad],
  ['L', x1, y1 + rad], ['C', x1, y1 + rad - k, x1 + rad - k, y1, x1 + rad, y1], ['Z']];
}
export function ellipsePath(r) {
  const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, rx = (r[2] - r[0]) / 2, ry = (r[3] - r[1]) / 2, k = 0.5523;
  return [['M', cx + rx, cy], ['C', cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry], ['C', cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy],
  ['C', cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry], ['C', cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy], ['Z']];
}
export function arrowHead(x1, y1, x2, y2, w) {
  const len = Math.max(6, w * 4.5), a = Math.atan2(y2 - y1, x2 - x1), sp = 0.45;
  return [['M', x2 - len * Math.cos(a - sp), y2 - len * Math.sin(a - sp)], ['L', x2, y2], ['L', x2 - len * Math.cos(a + sp), y2 - len * Math.sin(a + sp)]];
}
// a tick, cross or dot in its box, upright as the page is shown (rot: the page's turn, 3.13.0)
export function markPath(o) {
  const r = o.rect, p = o.sub === 'dot' ? ellipsePath([r[0] + (r[2] - r[0]) * 0.3, r[1] + (r[2] - r[0]) * 0.3, r[2] - (r[2] - r[0]) * 0.3, r[3] - (r[2] - r[0]) * 0.3]) : o.sub === 'check' ? null : crossPath(r); if (p) return p;
  const a = ((o.rot || 0) % 360 + 360) % 360; if (!a) return checkPath(r);
  const w = a % 180 ? r[3] - r[1] : r[2] - r[0], h = a % 180 ? r[2] - r[0] : r[3] - r[1], cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, c = Math.round(Math.cos(a * Math.PI / 180)), s = Math.round(Math.sin(a * Math.PI / 180));
  return checkPath([-w / 2, -h / 2, w / 2, h / 2]).map(([k, x, y]) => [k, cx + x * c - y * s, cy + x * s + y * c]);
}
export function checkPath(r) {
  const w = r[2] - r[0], h = r[3] - r[1];
  return [['M', r[0] + w * 0.12, r[1] + h * 0.52], ['L', r[0] + w * 0.4, r[1] + h * 0.2], ['L', r[0] + w * 0.9, r[1] + h * 0.85]];
}
export function crossPath(r) {
  const w = r[2] - r[0], h = r[3] - r[1], p = 0.15;
  return [['M', r[0] + w * p, r[1] + h * p], ['L', r[2] - w * p, r[3] - h * p], ['M', r[0] + w * p, r[3] - h * p], ['L', r[2] - w * p, r[1] + h * p]];
}
// Note icon in a 20×20 local box (y down), mapped by frame matrix m.
export function notePath(m) {
  const pts = [[2, 2], [18, 2], [18, 14], [9, 14], [5, 18], [5, 14], [2, 14]];
  const map = ([u, v]) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]];
  const p = pts.map(map);
  const lines = [[[5, 6], [15, 6]], [[5, 10], [13, 10]]].map(l => l.map(map));
  return { outline: [['M', ...p[0]], ...p.slice(1).map(q => ['L', ...q]), ['Z']], lines: lines.flatMap(([a, b]) => [['M', ...a], ['L', ...b]]) };
}
export function quadPolygon(q) { // UL UR LL LR -> polygon UL UR LR LL
  return [['M', q[0], q[1]], ['L', q[2], q[3]], ['L', q[6], q[7]], ['L', q[4], q[5]], ['Z']];
}
export function quadLine(q, where) { // where: 'under' | 'strike'
  const t = where === 'under' ? 0.1 : 0.48;
  const lx = q[4] + (q[0] - q[4]) * t, ly = q[5] + (q[1] - q[5]) * t;
  const rx = q[6] + (q[2] - q[6]) * t, ry = q[7] + (q[3] - q[7]) * t;
  const th = Math.hypot(q[0] - q[4], q[1] - q[5]) * 0.07;
  return { path: [['M', lx, ly], ['L', rx, ry]], width: Math.max(0.6, th) };
}
export function toSvgD(path) {
  return path.map(c => c[0] === 'Z' ? 'Z' : c[0] + c.slice(1).map(n => +n.toFixed(3)).join(' ')).join(' ');
}

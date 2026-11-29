#!/usr/bin/env python3
"""Registration check for zoom.mjs: finds each item by its colour in a screenshot and compares it with where the page
geometry says it must be.  stdin: {"png": path, "scale": devicePixelRatio, "boxes": {name: [l,t,r,b] client px}, "zoom": z}
stdout: {name: {"ok": bool, "err": px, "why": str}} for every item fully inside the view (others: skipped)."""
import json, sys
from PIL import Image

COL = {  # item -> (pixel test, how far its paint may extend past its box at zoom 1, in pt)
    'text':          (lambda r, g, b: r > 170 and g < 70 and b < 70, 1.0),
    'shape:ellipse': (lambda r, g, b: g > 120 and r < 90 and b < 90, 3.0),
    'line':          (lambda r, g, b: b > 160 and r < 70 and g < 70, 14.0),   # arrow head reaches past the end point
    'marker':        (lambda r, g, b: r > 190 and b > 190 and g < 90, 1.5),
    'stamp':         (lambda r, g, b: r > 210 and 95 < g < 180 and b < 70, 2.0),
    'image:sig':     (lambda r, g, b: r < 60 and 85 < g < 170 and 85 < b < 170 and abs(g - b) < 30, 1.0),
    'photo':         (None, 0),
}
MIN_COVER = {'text': 0.45, 'image:sig': 0.5}  # thin strokes: anti-aliasing eats the ends

def photo_edges(px, W, H, box, view, hits, s):
    # each photo edge inside the view: 3px in must be photo (light grey or a grid line), 3px out must not be photo grey
    l, t, r, b = box; d = 3 * s; bad, n, samples = [], 0, []
    light = lambda c: 212 <= c[0] <= 238 and abs(c[0] - c[1]) < 6 and abs(c[1] - c[2]) < 6
    photo = lambda c: 35 <= c[0] <= 240 and abs(c[0] - c[1]) < 8 and abs(c[1] - c[2]) < 8  # grey or a (blended) grid line; page is white, background dark
    def probe(x_in, y_in, x_out, y_out, edge):
        nonlocal n
        if not (view[0] + 2 < min(x_in, x_out) and max(x_in, x_out) < view[2] - 2 and view[1] + 2 < min(y_in, y_out) and max(y_in, y_out) < view[3] - 2): return
        if hits(min(x_in, x_out) - 2, min(y_in, y_out) - 2, max(x_in, x_out) + 2, max(y_in, y_out) + 2): return
        n += 1
        if not photo(px[int(x_in), int(y_in)]) or light(px[int(x_out), int(y_out)]): bad.append(edge); samples.append((edge, int(x_in), int(y_in), px[int(x_in), int(y_in)], int(x_out), int(y_out), px[int(x_out), int(y_out)]))
    for f in [i / 12 for i in range(1, 12)]:
        x, y = l + (r - l) * f, t + (b - t) * f
        probe(l + d, y, l - d, y, 'left'); probe(r - d, y, r + d, y, 'right'); probe(x, t + d, x, t - d, 'top'); probe(x, b - d, x, b + d, 'bottom')
    # the photo's own grid lines (every 100 of 1600 x 1200 px): each one in view must be dark exactly where the geometry puts it
    gl, gbad = 0, []
    if (r - l) / 1600 * 3 < 1.2: gl = -99  # grid lines thinner than ~1 device px: downscaling may drop them; edges decide
    dark = lambda c: c is not None and c[0] < 175 and abs(c[0] - c[1]) < 8 and abs(c[1] - c[2]) < 8
    at = lambda x, y: px[int(x), int(y)] if view[0] <= x < min(view[2], W) and view[1] <= y < min(view[3], H) else None
    def line_at(xs, ys):  # any dark pixel within ±2.5 px of the expected line
        return any(dark(at(x, y)) for x, y in zip(xs, ys))
    for k in (range(1, 16) if gl == 0 else []):
        x = l + (r - l) * k / 16
        for f in (0.37, 0.63):  # between horizontal lines, so only the vertical line can be dark
            y = t + (b - t) * (int(f * 12) + 0.5) / 12
            if not (view[0] + 6 * s < x < view[2] - 6 * s and view[1] + 6 * s < y < view[3] - 6 * s) or hits(x - 8 * s, y - 8 * s, x + 8 * s, y + 8 * s): continue
            gl += 1
            if not line_at([x + dx for dx in range(-int(2.5 * s), int(2.5 * s) + 1)], [y] * (2 * int(2.5 * s) + 1)) or dark(at(x + 25 * (r - l) / 1600, y)): gbad.append(('v', k, int(x), int(y)))
    for k in (range(1, 12) if gl >= 0 else []):
        y = t + (b - t) * k / 12
        for f in (0.37, 0.63):
            x = l + (r - l) * (int(f * 16) + 0.5) / 16
            if not (view[0] + 6 * s < x < view[2] - 6 * s and view[1] + 6 * s < y < view[3] - 6 * s) or hits(x - 8 * s, y - 8 * s, x + 8 * s, y + 8 * s): continue
            gl += 1
            if not line_at([x] * (2 * int(2.5 * s) + 1), [y + dy for dy in range(-int(2.5 * s), int(2.5 * s) + 1)]) or dark(at(x, y + 25 * (b - t) / 1200)): gbad.append(('h', k, int(x), int(y)))
    gl = max(gl, 0)
    if n < 4 and gl < 3: return {'ok': None, 'why': 'photo not measurable in view'}
    okk = not bad and not gbad
    return {'ok': okk, 'err': len(bad) + len(gbad), 'why': f'{n} edge + {gl} grid-line probes' + ('' if okk else f', off: edges {sorted(set(bad))} {samples[:1]} grid {gbad[:2]}')}

def main():
    a = json.load(sys.stdin)
    im = Image.open(a['png']).convert('RGB'); W, H = im.size; px = im.load()
    s, z = a.get('scale', 1), a['zoom']
    view = [v * s for v in a['view']]
    out = {}
    occ = [[v * s for v in o] for o in a.get('occ', [])]
    hits = lambda l, t, r, b: any(l < o[2] and r > o[0] and t < o[3] and b > o[1] for o in occ)
    for name, box in a['boxes'].items():
        if name not in COL: continue
        if name == 'photo':
            items = [[v * s for v in bx] for k, bx in a['boxes'].items() if k in COL and k != 'photo']
            busy = lambda l, t, r, b: hits(l, t, r, b) or any(l < i[2] + 12 * s and r > i[0] - 12 * s and t < i[3] + 12 * s and b > i[1] - 12 * s for i in items)
            out[name] = photo_edges(px, W, H, [v * s for v in box], view, busy, s); continue
        test, slack = COL[name]
        l, t, r, b = [v * s for v in box]
        inside = l >= view[0] and t >= view[1] and r <= view[2] and b <= view[3]
        if not inside: out[name] = {'ok': None, 'why': 'outside the view'}; continue
        if hits(l - 4 * s, t - 4 * s, r + 4 * s, b + 4 * s): out[name] = {'ok': None, 'why': 'under app UI'}; continue
        pad = (slack * z + 2.5) * s
        # search a generous area around the expected box: where is this item's paint really?
        sl, st, sr, sb = int(max(view[0], l - (r - l) - 60 * s)), int(max(view[1], t - (b - t) - 60 * s)), int(min(view[2], r + (r - l) + 60 * s)), int(min(view[3], b + (b - t) + 60 * s))
        xs, ys = [], []
        for y in range(st, min(sb, H)):
            for x in range(sl, min(sr, W)):
                if test(*px[x, y]): xs.append(x); ys.append(y)
        if len(xs) < 6: out[name] = {'ok': False, 'err': 999, 'why': 'not painted near its place'}; continue
        fl, ft, fr, fb = min(xs), min(ys), max(xs), max(ys)
        over = max(l - pad - fl, t - pad - ft, fr - (r + pad), fb - (b + pad), 0) / s
        cw, ch = (fr - fl) / max(1, r - l), (fb - ft) / max(1, b - t)
        need = MIN_COVER.get(name, 0.7)
        ok = over <= 0.01 and cw >= need and (ch >= need * 0.8 or name in ('line',))
        rel = [round(v / s / z, 2) for v in (fl - l, ft - t, fr - l, fb - t)]  # where the paint sits inside its box, in page units
        out[name] = {'ok': ok, 'err': round(over, 1), 'rel': rel, 'why': f'paint outside its box by {over:.1f}px, covers {cw:.0%} x {ch:.0%} of it'}
    print(json.dumps(out))

main()

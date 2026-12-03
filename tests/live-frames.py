# Synthetic camera frames for tests/livescan.mjs: invented pages photographed on a cluttered desk, with true
# perspective and exactly known corners. python3 tests/live-frames.py OUTDIR
import json, math, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
out = sys.argv[1]; W, H = 1920, 1440; rnd = random.Random(7)

def page(kind):
    im = Image.new('RGB', (850, 1100), (246, 244, 238)); d = ImageDraw.Draw(im)
    bar = lambda x, y, w, h=10, c=(60, 60, 66): d.rectangle([x, y, x + w, y + h], fill=c)
    if kind == 'A':   # report: dark header, paragraphs, a table
        d.rectangle([36, 36, 814, 140], fill=(34, 52, 86)); bar(70, 72, 420, 28, (240, 240, 240))  # printed pages keep a white margin
        for i in range(9): bar(60, 170 + i * 30, rnd.randint(520, 720))
        for r in range(7):
            for c in range(4): d.rectangle([60 + c * 182, 470 + r * 56, 60 + (c + 1) * 182, 470 + (r + 1) * 56], outline=(70, 70, 70), width=3)
        for i in range(5): bar(60, 900 + i * 30, rnd.randint(300, 700))
    elif kind == 'B': # two columns and a picture block
        bar(60, 60, 500, 30)
        d.rectangle([470, 140, 790, 480], fill=(120, 130, 150))
        for i in range(28): bar(60, 140 + i * 32, rnd.randint(250, 360))
        for i in range(14): bar(470, 520 + i * 32, rnd.randint(200, 320))
    else:             # form: boxes, check boxes, signature line
        bar(60, 60, 360, 26)
        for i in range(8): d.rectangle([60, 140 + i * 90, 790, 200 + i * 90], outline=(50, 50, 50), width=3); bar(80, 160 + i * 90, 140, 8, (120, 120, 120))
        for i in range(4): d.rectangle([60, 900 + i * 40, 88, 928 + i * 40], outline=(40, 40, 40), width=3)
        d.line([420, 1040, 790, 1040], fill=(30, 30, 30), width=4)
    return im

def desk():
    a = np.zeros((H, W, 3), np.float32); y = np.linspace(0, 1, H)[:, None]; x = np.linspace(0, 1, W)[None, :]
    base = np.array([96, 70, 52], np.float32); grain = 10 * np.sin(x * 90 + 3 * np.sin(y * 7)) + 6 * np.sin(y * 40)
    a[:] = base; a += (grain * 0.8)[..., None]; a *= (0.8 + 0.3 * x * (1 - 0.4 * y))[..., None]
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); d = ImageDraw.Draw(im)
    d.ellipse([1560, 80, 1840, 360], fill=(200, 205, 210)); d.ellipse([1600, 120, 1800, 320], fill=(70, 50, 40))   # a mug
    d.line([120, 1300, 520, 1380], fill=(20, 20, 30), width=16)                                                       # a pen
    d.rectangle([60, 120, 300, 320], fill=(180, 60, 60))                                                              # a red sticky
    return im

def coeffs(dst, src):  # PIL PERSPECTIVE: output (x,y) -> input
    A, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; b += [u, v]
    return np.linalg.solve(np.array(A, float), np.array(b, float)).tolist()

def shoot(bg, pg, quad, hand=False, dim=1.0):
    im = bg.copy(); src = [(0, 0), (850, 0), (850, 1100), (0, 1100)]
    c = coeffs(quad, src)
    warped = pg.transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC)
    mask = Image.new('L', pg.size, 255).transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC)
    # soft shadow under the page
    sh = Image.new('L', (W, H), 0); ImageDraw.Draw(sh).polygon([(x + 14, y + 18) for x, y in quad], fill=110); sh = sh.filter(ImageFilter.GaussianBlur(18))
    im = Image.composite(Image.new('RGB', (W, H), (20, 14, 10)), im, sh)
    im = Image.composite(warped, im, mask)
    if hand: ImageDraw.Draw(im).ellipse([quad[1][0] - 330, quad[1][1] - 160, quad[1][0] + 260, quad[1][1] + 520], fill=(205, 160, 130))
    a = np.asarray(im).astype(np.float32) * dim
    yy, xx = np.mgrid[0:H, 0:W]; vign = 1 - 0.25 * (((xx - W / 2) / W) ** 2 + ((yy - H / 2) / H) ** 2) * 4
    a = a * vign[..., None] + np.random.default_rng(len(quad) * 7 + int(dim * 10)).normal(0, 4, a.shape)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))

bg = desk(); A, B, C = page('A'), page('B'), page('C'); truth = {}
F = 1390.0  # focal length in px for a 1920-px wide frame (≈ a phone's main camera)
def project(tilt_x=12, tilt_y=-6, spin=2, tx=0.0, ty=0.0, dist=14.2):
    # a Letter page (8.5 × 11 in) in 3-D, tilted and turned, seen by a pinhole camera: physically consistent perspective
    ax, ay, az = map(math.radians, (tilt_x, tilt_y, spin))
    Rx = np.array([[1, 0, 0], [0, math.cos(ax), -math.sin(ax)], [0, math.sin(ax), math.cos(ax)]])
    Ry = np.array([[math.cos(ay), 0, math.sin(ay)], [0, 1, 0], [-math.sin(ay), 0, math.cos(ay)]])
    Rz = np.array([[math.cos(az), -math.sin(az), 0], [math.sin(az), math.cos(az), 0], [0, 0, 1]])
    pts = np.array([[-4.25, -5.5, 0], [4.25, -5.5, 0], [4.25, 5.5, 0], [-4.25, 5.5, 0]]) @ (Ry @ Rx @ Rz).T + np.array([tx, ty, dist])
    return [(F * x / z + W / 2, F * y / z + H / 2) for x, y, z in pts]
END = project()
def save(name, im, q): im.save(f'{out}/{name}.jpg', quality=88); truth[name] = [list(map(float, p)) for p in q] if q else None
for i in range(10):
    t = i / 9 * 0.92; q = project(spin=2 + (1 - t) * 16, tx=(1 - t) * -3.6, ty=(1 - t) * 0.8); save(f'move{i}', shoot(bg, A, q), q)
save('A', shoot(bg, A, END), END); save('B', shoot(bg, B, END), END); save('C', shoot(bg, C, END), END)
save('Adim', shoot(bg, A, END, dim=0.62), END)
save('hand', shoot(bg, A, END, hand=True), None)
save('desk', shoot(bg, Image.new('RGB', (850, 1100), (96, 70, 52)), [(0, 0), (1, 0), (1, 1), (0, 1)]), None)
CUT = project(tx=-6.0); save('cut', shoot(bg, B, CUT), CUT)  # left side well outside the frame
# capture checks (2.39): out of focus, glare on the page, page too small in the picture, too dark
save('blur', shoot(bg, A, END).filter(ImageFilter.GaussianBlur(4.5)), END)
g = shoot(bg, A, END); gd = ImageDraw.Draw(g); cx, cy = sum(p[0] for p in END) / 4, sum(p[1] for p in END) / 4
for r, v in ((150, 235), (110, 250), (80, 255)): gd.ellipse([cx - r * 1.4 + 120, cy - r - 60, cx + r * 1.4 + 120, cy + r - 60], fill=(v, v, v))
save('glare', g, END)
SMALL = project(dist=21.5); save('small', shoot(bg, C, SMALL), SMALL)
save('dark', shoot(bg, B, END, dim=0.18), END)
save('blurC', shoot(bg, C, END).filter(ImageFilter.GaussianBlur(4.5)), END)
json.dump(truth, open(f'{out}/truth.json', 'w'))
print('frames:', len(truth))

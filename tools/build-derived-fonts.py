#!/usr/bin/env python3
"""Build the derived font files PDF Studio bundles (2.16): free look-alikes of Palatino, Bookman, Century Schoolbook,
Century Gothic / Avant Garde (TeX Gyre) and Segoe UI (Selawik).

TeX Gyre (GUST Font License = LPPL 1.3c): Latin subset, outlines converted from CFF to TrueType (so pdf-lib embeds
them like every other bundled font), and renamed "<Name> PS" as the licence requests for derived fonts.
    unmodified originals: https://ctan.org/pkg/tex-gyre  (Debian: fonts-texgyre)
Selawik (SIL OFL 1.1, Reserved Font Name "Selawik"): compiled from Microsoft's sources with fontmake and only
WOFF/WOFF2-compressed - no glyph, table or name changes, which the OFL FAQ allows without renaming.
    sources: https://github.com/microsoft/Selawik

Usage: build-derived-fonts.py <tex-gyre-otf-dir> <selawik-ttf-dir> <out-dir>
"""
import os, sys
from fontTools.ttLib import TTFont, newTable
from fontTools import subset
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

GYRE, SELAWIK, OUT = sys.argv[1:4]
# the same "latin" range Fontsource uses for every other bundled family
LATIN = ("U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,"
         "U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD")
STY = {"regular": "400-normal", "bold": "700-normal", "italic": "400-italic", "bolditalic": "700-italic"}
STYNAME = {"regular": "Regular", "bold": "Bold", "italic": "Italic", "bolditalic": "Bold Italic"}
FAMS = {"pagella": "Pagella", "bonum": "Bonum", "schola": "Schola", "adventor": "Adventor"}


def unicodes(spec):
    out = []
    for part in spec.split(","):
        a, _, b = part[2:].partition("-")
        out += range(int(a, 16), int(b or a, 16) + 1)
    return out


def to_truetype(f):
    order = f.getGlyphOrder(); gs = f.getGlyphSet(); glyphs = {}
    for g in order:
        pen = TTGlyphPen(gs); gs[g].draw(Cu2QuPen(pen, 1.0, reverse_direction=True)); glyphs[g] = pen.glyph()
    f["loca"] = newTable("loca"); glyf = f["glyf"] = newTable("glyf"); glyf.glyphOrder = order; glyf.glyphs = glyphs
    del f["CFF "]
    for t in ("VORG",):
        if t in f: del f[t]
    glyf.compile(f)
    for g, gl in glyphs.items():
        if hasattr(gl, "xMin"): f["hmtx"][g] = (f["hmtx"][g][0], gl.xMin)
    maxp = f["maxp"] = newTable("maxp"); maxp.tableVersion = 0x00010000
    for k in ("maxZones",): setattr(maxp, k, 1)
    for k in ("maxTwilightPoints", "maxStorage", "maxFunctionDefs", "maxInstructionDefs", "maxStackElements", "maxSizeOfInstructions"): setattr(maxp, k, 0)
    maxp.maxComponentElements = max([len(getattr(g, "components", []) or []) for g in glyphs.values()] + [0])
    post = f["post"]; post.formatType = 2.0; post.extraNames = []; post.mapping = {}; post.glyphOrder = order
    f.sfntVersion = "\x00\x01\x00\x00"


def rename(f, fam, sty):
    family = f"{fam} PS"; full = f"{family} {STYNAME[sty]}"; ps = f"{fam}PS-{STYNAME[sty].replace(' ', '')}"
    rib = STYNAME[sty] if sty in ("regular", "bold", "italic", "bolditalic") else "Regular"
    note = (f"{family} is a Latin subset of TeX Gyre {fam}, converted to TrueType outlines and renamed by PDF Studio "
            f"(GUST Font License / LPPL 1.3c). Unmodified original: https://ctan.org/pkg/tex-gyre")
    name = f["name"]
    for rec in list(name.names):
        if rec.nameID in (1, 3, 4, 6, 16, 17, 21, 22): name.removeNames(nameID=rec.nameID)
    for nid, val in ((1, family), (2, rib), (3, f"{ps};PDF Studio"), (4, full), (6, ps)):
        name.setName(val, nid, 3, 1, 0x409); name.setName(val, nid, 1, 0, 0)
    old = name.getDebugName(5) or ""
    name.setName(f"{old}; {note}"[:5000], 5, 3, 1, 0x409)


os.makedirs(OUT, exist_ok=True)
for key, fam in FAMS.items():
    for sty, slug in STY.items():
        f = TTFont(os.path.join(GYRE, f"texgyre{key}-{sty}.otf"), recalcTimestamp=False)
        opt = subset.Options(); opt.layout_features = ["*"]; opt.name_IDs = ["*"]; opt.notdef_outline = True
        opt.hinting = False; opt.glyph_names = False; opt.drop_tables += ["DSIG"]
        s = subset.Subsetter(opt); s.populate(unicodes=unicodes(LATIN)); s.subset(f)
        to_truetype(f); rename(f, fam, sty)
        base = os.path.join(OUT, f"{key}-ps-latin-{slug}")
        for flavor in ("woff", "woff2"):
            f.flavor = flavor; f.save(f"{base}.{flavor}")
        print("built", base)

# Selawik: compression only (font data unchanged)
for sty, slug in (("Regular", "400-normal"), ("Bold", "700-normal")):
    for flavor in ("woff", "woff2"):
        f = TTFont(os.path.join(SELAWIK, f"Selawik-{sty}.ttf"), recalcTimestamp=False, recalcBBoxes=False)
        f.flavor = flavor; f.save(os.path.join(OUT, f"selawik-latin-{slug}.{flavor}"))
    print("compressed Selawik", sty)

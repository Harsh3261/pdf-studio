#!/usr/bin/env python3
"""Stamp a release: version.json -> every module/CSS URL gets ?v=VERSION, sw.js is regenerated.

Why: an installed service worker (or the browser's HTTP cache) must never serve the previous
build's code to a new page. Versioned URLs make every release a different set of URLs.
Usage: python3 release.py 2.1.2
"""
import base64, hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
if len(sys.argv) > 1:
    json.dump({"version": sys.argv[1]}, open("version.json", "w"))
V = json.load(open("version.json"))["version"]
STAMP = "?v=" + V

def sub(path, pattern, repl):
    s = open(path, encoding="utf-8").read()
    n = re.sub(pattern, repl, s)
    open(path, "w", encoding="utf-8").write(n)

# 1) JS: static/dynamic relative imports and vendor URLs built with import.meta.url
for f in sorted(os.listdir("js")):
    if not f.endswith(".js"):
        continue
    p = os.path.join("js", f)
    sub(p, r"((?:from\s*|import\(\s*)')(\.{1,2}/[^'?]+\.m?js)(?:\?v=[^']*)?'", lambda m: f"{m.group(1)}{m.group(2)}{STAMP}'")
    sub(p, r"(new URL\(')(\.\./vendor/[^'?]+\.m?js)(?:\?v=[^']*)?'", lambda m: f"{m.group(1)}{m.group(2)}{STAMP}'")
    sub(p, r"export const APP_VERSION = '[^']*';", f"export const APP_VERSION = '{V}';")
# 2) HTML + CSS entry points
html = open("index.html", encoding="utf-8").read() # the security policy lets exactly these inline scripts run
inline = " ".join("'sha256-" + base64.b64encode(hashlib.sha256(m.encode()).digest()).decode() + "'" for m in re.findall(r"<script>(.*?)</script>", html, re.S))
sub("index.html", r"('wasm-unsafe-eval') .*?(https://accounts\.google\.com/gsi/;)", lambda m: f"{m.group(1)} {inline} {m.group(2)}")
sub("index.html", r'(href="css/app\.css)(?:\?v=[^"]*)?"', lambda m: f'{m.group(1)}{STAMP}"')
sub("index.html", r'(src="js/app\.js)(?:\?v=[^"]*)?"', lambda m: f'{m.group(1)}{STAMP}"')
sub("css/app.css", r"(@import url\('fonts\.css)(?:\?v=[^']*)?'", lambda m: f"{m.group(1)}{STAMP}'")

# 3) service worker precache list (stamped URLs exactly as the page requests them)
files, late, asked = [], [], [] # (late: the fonts written into saved files and drawn for PDFs without their own – 11 MB, fetched last, 3.14.0)
for root, dirs, fs in os.walk("."):
    if root.startswith(("./.git", "./vendor/cmaps", "./tests")):
        continue
    for fn in fs:
        p = os.path.join(root, fn)[2:]
        if p == ".git": continue  # (a work copy made with git worktree has a file of that name)
        if p.startswith("vendor/reader/") and not p.endswith(".mjs"): continue  # (13 MB, fetched only when asked for)
        if p.endswith((".woff", ".ttf")):
            (asked if p.startswith("fonts/script/") else late).append(p) # (fonts/script: 10 MB of other scripts, kept once they are used – with a fingerprint, so an update does not lose them, 3.14.0)
            continue
        if p.endswith((".md", ".py", ".zip")) or p in ("phone-test.html", "sw.js", "version.json", "sw.template.js", "release.py"):
            continue
        if p.endswith((".js", ".mjs")) and p.startswith(("js/", "vendor/")):
            p += STAMP
        if p == "css/app.css" or p == "css/fonts.css":
            p += STAMP
        files.append(p)
late.sort(key=lambda p: (not p.startswith("fonts/VistaSymbols"), not p.startswith("fonts/Liberation"), p.startswith("vendor/"), p))
files = ["./"] + sorted(files) + late
# content fingerprints: the service worker keeps files by fingerprint across releases, so an update downloads only
# the files that really changed (and can never serve a file whose content differs from this release's)
hashes = {}
for f in files[1:] + sorted(asked):
    p = f.split("?")[0]
    if os.path.exists(p): hashes[p] = hashlib.sha256(open(p, "rb").read()).hexdigest()[:20]
sw = open("sw.template.js", encoding="utf-8").read()
sw = sw.replace("__VERSION__", "pdfstudio-" + V).replace("__PRECACHE__", ",\n  ".join(json.dumps(f) for f in files)).replace("__HASH__", json.dumps(hashes, separators=(",", ":")))
open("sw.js", "w", encoding="utf-8").write(sw)
missing = [f for f in files if f != "./" and not os.path.exists(f.split("?")[0])]
print(f"release {V}: {len(files)} precached files" + (f"; MISSING {missing}" if missing else ""))

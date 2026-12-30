# PDF Studio tests (not part of the site)

Run these before every push. Both need Node, Playwright and Chrome.

- `sweep.mjs` – every placing tool (text, Fill & Sign text, rectangle, draw, stamp, signature, date, check, highlight),
  undo and save, on a Blank PDF and a Photos to PDF document, with mouse and with touch.
  Serve the site: `python3 -m http.server 8080`, then `node tests/sweep.mjs http://localhost:8080/`.
- `coldopen.mjs` – the update path. A browser profile holds an OLD release's service worker and offline cache,
  the site is updated, the app is cold-opened and the FIRST document (blank and photos) is used straight away,
  on desktop and phone touch, for "last visit more than 10 minutes ago" and "within 10 minutes" (GitHub Pages
  caches pages for 10 minutes). Passes only if everything works with no reload by the user.
  Setup: an old build in `OLD_BUILD`, this build in `NEW_BUILD`, then
  `python3 tests/ghserver.py <SRV_LINK> 8090` (sends GitHub's cache header) and `node tests/coldopen.mjs`.

- `drag.mjs` – placed items win the touch: text, marker, circle, stamp, signature dragged on Photos to PDF
  pages follow the finger exactly (per-frame check), the page photo never moves, a drag on bare photo pans, nudge arrows.
- `zoom.mjs` (+ `regcheck.py`) – zoom integrity. Text, circle, arrow, marker, stamp and signature on a photo page and an
  ordinary page; buttons 100→~200→~50→100%, two quick + taps, pinch out/in (real two-finger touch on the phone,
  ctrl+wheel on desktop), double-tap. After every step the screenshot is checked pixel by pixel: each item's paint sits
  where the page geometry puts it (and at the same place inside its box as at 100%), the photo's edges and its own grid
  lines are where they belong, the point under the fingers/centre stayed put, and the markup layer is a fresh element.
  Zoom while typing: the open editor stays on its text. `FAULT=text|photo` nudges a layer after each zoom: the check
  must fail (negative control).
  Chrome: `node tests/zoom.mjs http://localhost:8080/`.  WebKit (WebKitGTK, Safari's engine family):
  `apt install webkit2gtk-driver xvfb`, `xvfb-run -a WebKitWebDriver --port=4444 &`, `ENGINE=webkit node tests/zoom.mjs`
  (driver client: `wd-webkit.mjs`).
- `fontid.mjs` – fonts + identification: a PDF whose lines use Calibri (subset-tagged), Calibri Bold, ArialMT,
  TimesNewRomanPSMT, Georgia Italic, Roboto, Segoe UI, Consolas, an unknown real name, and the made-up names
  "CIDFont+F1" and "T1_0". Tapping each line names the font and size (toast + item bar) and picks: exact (bundled),
  same-width twin, nearest, by style, or "can't be identified – pick one"; "exact" only for the bundled one. The 16 new
  families are in the grouped menu, load on screen, and each retyped line is saved in its identified font.
- `protect.mjs` – protect & unlock (qpdf WebAssembly on the device), every output checked with the system qpdf:
  password to open + blocked printing/editing + owner password (AES-256 R6; wrong password refused; owner password
  works), restrictions only (opens without a password, "can't be lifted later" said plainly), unlocking a file opened
  with its password and an owner-restricted file (edit → saves unencrypted), "Just view" → Save offers Unlock, the
  honest password prompt, and an unknown password leaving the file shut.
- `shapes.mjs` – circles and rectangles are outlines (main editor), even with a fill stored by an older
  version: the photo shows through unchanged (screen pixels), saved annotations carry no interior colour, a fill picked
  for the tool lasts the session only. Run against the 2.7.0 build it fails (reproduces the filled circles).
- `redactcarry.mjs` – text pushed on to the next page and then redacted is gone from the whole file, including the app's own
  `/VistaCarry` note; without redactions that note is still kept. Also: a link cannot change the Google client ID without
  asking, and the start-screen tiles are left-aligned. `node tests/redactcarry.mjs http://localhost:8080/`.
- `e2e/` – Playwright smoke tests on the files in `samples/`, run by `.github/workflows/e2e.yml` on every push. Here: `cd tests/e2e && npm install && npx playwright test`.
- `symbols.mjs` – every symbol of the panel typed, shown and saved with a real glyph. `scanlook.mjs` – text edited on scans, and OCR of Ø ± ° and a grainy page.
- `functions.mjs` – function-by-function sweep, each result checked in the saved file (pdftotext / pdfinfo / pypdf /
  qpdf / pdfimages): open, blank, Photos to PDF, add text, font identification, circle/rectangle (no fill), arrow,
  freehand, stamp, highlight, sticky note, number marker, undo/redo, Fill & Sign (date, tick, signature), create + fill
  form fields, flatten comments (incl. ones already in the file) + forms, insert/rotate/delete/reorder pages, redaction
  (text gone from the decompressed bytes), search, extract, split, pages to images, merge, compression; on phone touch:
  crop (screen after Done + page boxes in the file + render) and the iPhone "Save to Files…" share path (share stubbed).
  Reports features not built yet as FAIL (copy text / .txt, recent files, page resize).
- `scan.mjs` – scan mode with synthetic phone photos of known geometry (a Letter sheet seen by a pinhole camera, tilted,
  with a shadow): corners found (vs. the true ones), a corner drag, Detect again, the true page shape recovered (Letter),
  white page with the shadow gone, level text lines, B&W truly black/white, a second page, the saved PDF; a photo with no
  page asks for the corners by hand; harder photos (light table, page filling the frame, rotated 30°, busy background).

Release: `python3 release.py X.Y.Z` stamps every code/CSS URL with the version and regenerates `sw.js`.
- `crash.mjs` – the iPhone "page crashed" class. A Spectrum-style flood of 90 colours on a selected rectangle (main
  editor) and circle: the colour input never leaves the page while its picker is open (iPhone Safari
  crashes if it does), a bar rebuild asked for meanwhile waits, the colour follows, one Undo takes the drag back.
  Width slider dragged with mouse / finger is never rebuilt mid-drag. After zooming, every page canvas that left the
  page was shrunk to 0×0 (iPhone frees canvas memory only then) and page canvases stay within budget. An A1 drawing:
  export at 600 dpi and redaction stay within iPhone's 16.7 MP canvas limit and are not blank. A closed report's
  photos are released, the new one shows. An uncaught error shows a message. Desktop + phone touch (iPhone browser id).
- `livescan.mjs` + `live-frames.py` – the live camera scan, fed through getUserMedia by a fake camera showing synthetic
  frames (invented pages on a cluttered desk, projected by a pinhole camera so the page's true shape is known). Outline
  traced live and following a moving page; no capture while it moves; automatic capture when still, corners to ~1 px;
  Letter shape recovered; the same page (also dimmer) never captured twice; next page after a hand swap and after a swap
  in place; page cut off → "move back"; Auto off + shutter; Retake; Black & white; camera released in the background
  and restarted; Done; saved PDF; denied / no camera / no camera API; Scan page into an open PDF; phone touch layout.
- `polish.mjs` – zoom menu (Fit width / Fit page / 50–400% / typed %, bad value refused, Escape / tap outside, fits a
  phone); markup on photo pages gets a contrasting edge by itself (none on ordinary pages), Edge on/off, edge colour
  follows the shape colour, edge printed in the saved PDF; drawing previews look like the finished mark
  yellow + edge); no "Step x of y" label on any start screen. Desktop + phone touch.
- `picker-real.mjs` – the custom colour picker with REAL mouse input: visible Chrome on Xvfb, OS-level mouse via
  xdotool into Chrome's own colour-picker popup (page-level automation cannot reach that popup: its clicks land on the
  page underneath, which rightly closes the picker). Click, 12-move drag, hue-slider drag and press-and-hold each set
  the shape to exactly the picked colour while the picker stays open (main editor); click outside
  closes it; Ctrl+Z goes back. Both "Photos" buttons of the no-camera screen open the system file dialog.
  Needs Xvfb + xdotool (apt-get install xdotool).
- `basics.mjs` – Copy text (document as saved, added text included; this page / all; clipboard; .txt file), Page size
  (Letter → A4 all pages: on screen and saved, original text moved/scaled exactly, form field moved with its value,
  own marks scaled; Undo; this page only; Keep size warns about cutting; landscape stays landscape; rotated page;
  photo page; protected file refused with a message), Recent files (open/save remembered, thumbnail,
  reopen, survives reload, max 8, remove, Turn off/on, Clear). Desktop + phone touch.
- `swcache.mjs` – updates download only what changed: release A installed (every file kept by content fingerprint in
  the shared cache), site switched to release B with one changed file; B takes over; only B's own code (≈1.4 MB, never
  answered from A's files) and the changed file reach the server – no fonts, PDF worker or engines (whole app ≈18 MB);
  the stale copy is dropped; served files match B byte for byte; offline B opens and loads its engine.
  `GH_LOG=/tmp/gh-access.log` on tests/ghserver.py records what reaches the server.
- `ocr.mjs` + `ocr-pages.py` – searchable scans: invented sentences drawn with a real font (every word's box known).
  Image-only PDF page found (page with real text skipped), 46/46 words read and placed within a third of a line height;
  Search highlights the word on the picture; Copy text includes it; saved PDF: pdftotext finds every word at its place
  and the page renders pixel-identical (invisible layer); Undo; phone-photo-looking page; sideways photo turned upright
  in the app; Stop part-way; offer after a camera scan; offline (engine + model from the app's cache). Desktop + phone.
- `theme.mjs` – Auto/Light/Dark: theme in place before the page body exists (no flash), browser bar and iPhone status-bar style follow it, measured text contrast ≥ 4.5:1 on the start screen, tools tray and a panel in both themes, camera stays dark, Dark remembered over a reload, Auto follows the phone live, Light stays light.
- `userfonts.mjs` – fonts 2.16: tapping text set in Palatino, Bookman, New Century Schoolbook, Avant Garde names their same-width twins (Pagella, Bonum, Schola, Adventor); Verdana, Impact, Gill Sans, Segoe UI, Century Gothic their look-alikes; all 8 new families draw. Your fonts: adds a TTF pair, a WOFF and a CFF .otf in one go; refuses .woff2, .ttc, a font whose licence forbids embedding and a text file, each with its reason; the menu's “Your fonts” group; text set in an added font matches it exactly; “＋ Add a font…” in a selected text box's menu picks the added font; the saved PDF embeds every font (CFF whole, written as CIDFontType0/FontFile3, no reader warnings), text written per font; survives a reload; Remove. Desktop + phone touch. Fixtures are made from fonts on the test machine.
- `compare.mjs` – Compare versions: two revisions of an invented 3-page quality plan (words changed, words added at a line end, a page inserted, a sentence deleted, a drawn box moved) → exactly those six changes listed; pages paired around the inserted page; overlay pixels red (only old) / blue (only new) / grey (both); changed words boxed, the moved box marked as a changed area; Older / Newer views; ‹ › and the list jump between pages; the report PDF (4 pages: summary + one overlay per changed page, every change listed, clean); “Add as comments” puts 5 highlights + 1 note on the right pages, saved as real annotations, Undo removes them; roles reversed (this PDF is the older one); identical files → “No differences”; a 6-page re-flowed text with one word added and a hyphenated word → only that word; password-protected and non-PDF files refused with a reason; Cancel. Desktop + phone touch.
- `marks.mjs` – Header & footer, Bates, Watermark, Print on a 4-page PDF: “Page X of Y” on every page; pages 2–4 numbered from 1 with the file name, date and Bates numbers HD-00100…; numbers follow a moved page; a sideways page and a cropped page get their footer at the bottom as shown, upright / inside the crop (positions read back from the saved PDF); watermark behind the page (the page's dark box stays dark) and on top (tinted), text in every page; Print hands the built PDF to the print dialog (headless Chrome can't show one, so the frame's print call is counted); closing without Update restores, Undo / Redo, Remove. Desktop + phone touch.
- `docinfo.mjs` – Bookmarks, links, properties: a 5-page PDF with a nested outline (a named destination, a place on a page), page-1 links (to a place, to a named destination, a web address, next page) and a title / author → the bookmark tree with page numbers, folding, jumping; links jump with Pan and show “Back to page 1”, the web link asks first, Select ignores links; add / rename / delete bookmarks, Undo / Redo; bookmarks follow a moved page; the saved outline read back with pypdf (titles, pages, the place on the page, nesting); properties show the facts, edited title / author / keywords are in the saved file; a PDF without bookmarks says so and saves none. Desktop + phone touch.
- `less.mjs` – controls out of the way: the zoom pill fades when untouched and returns when touched; it steps aside while drawing; the tool hint shrinks to Done after the first stroke; handles are small dots with see-through finger-sized grab areas and still resize; the options bar folds to a chip and back, remembered after reopening; a 30-page document gets a page handle that drags to the end with “Page 30 / 30”, a 2-page one doesn't. Desktop + phone touch.
- `livereview.mjs` – camera check after each capture (same synthetic camera as livescan.mjs): nothing added until Keep; Retake captures again; the kept page isn't taken twice; clean-up changed in the check re-cleans it; Done closes and offers OCR; “Check each page” off = continuous capture, remembered; Photo Report camera (photos, always checked): Keep starts the report, Retake adds nothing, Done; its Camera button. Desktop + phone touch.
- `editscan.mjs` – Edit text on scans (photo page and image-only PDF): offer to read the page, OCR, 6 tappable lines, a tapped line names itself as scanned text with its size, size / paper / ink sampled, retyped, saved: new line real text once, old line's words gone from the text layer, other lines searchable, clean file; Undo. Desktop + phone touch.
- `redactleak.mjs` – redacted words are nowhere in the saved file: 28 small PDFs (`files/redact/`, made by `redactleak-fixture.py`) each hide the word in one more place; ordinary pages stay text.
- `signlater.mjs` – a signed PDF changed afterwards is called changed, also when somebody signs it again; a second signature on unchanged pages is fine.
- `photobatch.mjs` – many photos at once (3.12.0): the count and Stop, each photo opened and held once, order by date taken, a file that is no picture, Clean scan for a batch
  (pages cut out, straight, white), one step to undo, the work back after a reload.
- `filters.mjs` – the clean-up filters measured on made-up pages: shadows, marker, stamp, pencil, shaded boxes, a picture on the page, lined paper (Notes), a blueprint, and a photo that is
  not a page. Release 3.11.0 fails half of it.
- `audit-save.mjs` (3.13.0) – saving, redaction, protection, Compress and PDF/A: one check or more for every fault of the save audit
  (inherited page entries, link addresses with a bracket, lines cut at a mark's edge, soft edges and rotation marks in Compress,
  form letters, bookmarks, merged files, Sanitize, passwords, print colours …). It makes its own files; needs qpdf, poppler and
  python3 with Pillow + pikepdf. Against 3.12.0 nearly every line fails. `node tests/audit-save.mjs http://localhost:8080/`.
- `audit-text.mjs` (3.14.0) – editing the words of a PDF: every fault of the text audit, through the real path (tap, type, Save, Download) and read back from the
  saved file; needs poppler and mutool. Against 3.12.0 most lines fail. `node tests/audit-text.mjs http://localhost:8080/ [group,group]`.
- `audit-ui.mjs` – the interface: keys, focus, Back, messages, words, colors; every panel at 320, 390, 768 and 1280 px (nothing cut off, 44 px for a finger). 3.13.0 fails it.
- `audit-robust.mjs` (3.14.0) – offline start and save, updates while the app is open, recovery in two tabs, blocked site data, names with code in them, the security policy: serves two
  releases of the app by itself (made with release.py in /tmp); `node tests/audit-robust.mjs [folder of the app]`, `ONLY=start,update` runs some of it. Against 3.13.1 34 checks fail.
  The page has a security policy now: a script that runs strings as code in the page (`eval`, `new Function`) needs `bypassCSP: true` in its newContext. After a change of a script inside
  index.html run release.py (it writes the script's fingerprint into the policy).
- `audit-pages.mjs` (3.13.0) – merge, split, comments, forms, signing, measuring, page marks: every fault of the pages audit, checked on the saved file; needs qpdf, mutool and python3 with pikepdf (`audit-pages-fixture.py` makes its files).
- `audit-convert.mjs` (3.13.0) – conversions, Compare, Batch, copied text, page ranges, links: 85 checks (`audit-convert-fixture.py` makes its files).
- `audit-stamps.mjs` (3.13.0) – stamps are saved with a name of their own.
- `exportnotes.mjs` (3.13.1) – Word, Excel and copied text of PDFs with links, highlights and other notes.
- `audit-scan.mjs` (3.14.0) – page finding, clean-up filters, text recognition, undo and page size of scans, on pictures drawn in the test.

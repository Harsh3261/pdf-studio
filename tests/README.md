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

- `report.mjs` – Photo Report section: title → first photo → circle, arrow, points, text on the photo → description under
  the photo → add page → undo → Make PDF; desktop and phone touch, plus a blank-title report. `node tests/report.mjs http://localhost:8080/`.
- `desc.mjs` – Photo Report description formatting: bold / italic on selected words, font + size, honest disabled
  B/I for families without those faces, real faces embedded in the PDF; desktop and phone touch.
- `drag.mjs` – placed items win the touch: text, marker, circle, stamp, signature dragged on Photo Report and Photos to PDF
  pages follow the finger exactly (per-frame check), the page photo never moves, a drag on bare photo pans, nudge arrows.
- `summary.mjs` – Photo Report title-page summary: box under the title on the start screen; typed text prints under the
  title on page 1 (title → summary → rule → date); editable on the page (rule/date follow); blank prints nothing and
  takes no space in the PDF. Desktop + phone touch, qpdf-checked.

Release: `python3 release.py X.Y.Z` stamps every code/CSS URL with the version and regenerates `sw.js`.

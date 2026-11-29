# PDF Studio

A PDF editor that runs entirely in the browser. Files are opened, edited and saved on the device; nothing is uploaded and no external service is called. It is a static PWA for GitHub Pages and works offline after the first visit.

Built by Harsh Patel

## Features
- **View:** fast rendering of large files (only pages near the screen keep a canvas), thumbnails and page organizer, zoom (buttons, pinch, Ctrl+wheel, fit width/page), go to page, full-text search with *highlight all* and *mark all for redaction*.
- **Comment:** highlight, underline and strike-through snapped to the text, sticky notes, freehand drawing, rectangle, ellipse, line, arrow and stamps (with optional date). Each is saved as a real PDF annotation with an appearance stream, so it is editable in Acrobat. A comments list can also delete existing annotations.
- **Edit:** edit an existing line of text — tapping it names the PDF's font and size, then retypes it in the same font when bundled, in a free same-width twin for Office fonts (Calibri → Carlito, Cambria → Caladea, Georgia → Gelasio, Arial/Helvetica → Arimo, Times → Tinos, Courier → Cousine), or in the nearest look-alike, always saying which; fonts a PDF keeps no real name for ("CIDFont+F1", "T1_0") are reported as unidentifiable and you pick. Add text in 31 font families, images, whiteout, crop.
- **Forms:** fill existing text, multi-line, checkbox, radio and dropdown fields. Create new text, multi-line, checkbox, dropdown and signature fields. Optionally flatten.
- **Sign:** drawn, typed (three script fonts) or uploaded signature and initials, saved on the device, placed freely or into signature fields. This is a visual signature, not a certificate-based digital signature.
- **Appearance:** Auto (follows the phone's light / dark setting), Light or Dark – on the start screen. The light theme is warm paper; every text is at least 4.5:1 contrast in both themes.
- **Searchable scans (OCR):** scanned and photo pages – and PDF pages that are only pictures – are read on the device (Tesseract compiled to WebAssembly, English model, bundled; works offline). The words are written into the saved PDF as an invisible text layer exactly over the picture, so it can be searched, selected and copied in any app; Search and Copy text find them here too. Offered after a camera scan; Export → Searchable (OCR) for any document. Stop any time; Undo removes it.
- **Recent files:** the start screen lists the last 8 PDFs you opened or saved (thumbnail, pages, size, when) – one tap reopens; kept only on this device; remove one, Clear, or Turn off.
- **Copy text / Save as .txt:** the document's text as it will be saved (your added text included), this page or all pages; Copy to the clipboard or save a .txt file.
- **Page size:** Letter, A4, Legal, A3, A5, Tabloid for this page or all pages – content scaled to fit (or kept at its size) and centred, orientation kept, form fields and your own marks move with it; Undo puts it back.
- **Zoom:** pinch, double-tap, + / −, or tap the % for Fit width / Fit page / 50–400% or type an exact percentage.
- **Markup on photos stays visible:** shapes, lines and arrows drawn on a photo or scanned page get a thin contrasting edge (dark round light colours, white round dark ones) – on screen and in the saved PDF; Edge on/off for any shape. Photo Report has Circle, Box, Arrow, Point and Text.
- **Live camera scan:** the camera stays live and traces the page's outline on screen; when the page holds still it is captured by itself, straightened and cleaned, and the camera waits for the next page (swap pages in place – the same page is never taken twice). Shutter, Auto capture on/off, Retake, clean-up mode (Auto / Grayscale / Black & white / Original); the phone's own camera and Photos stay one tap away. Camera released when done or when the app goes to the background.
- **Scan:** photograph a page (or pick a photo): its edges are found (adjustable corners), it is straightened with a true perspective correction (the page's real shape is recovered, snapped to Letter/A4 when close), and cleaned up — Auto (white page, shadows removed), Grayscale, Black & white or Original, with contrast and sharpen — then added as a PDF page; scan more pages in a row (Pages → Scan page adds to an open document).
- **Pages:** merge/insert PDFs, images as pages, blank pages, reorder (drag), rotate, duplicate, delete, crop, extract, split (every N pages or by ranges, as a ZIP).
- **Protect / export:** password protection (AES-256: a password to open, and/or blocked printing, copying or editing with an owner password), unlocking a copy of a protected PDF (with its password, or removing an author's restrictions), true redaction (affected pages are rebuilt as images with the content removed), compression (re-encodes images; text stays vector), pages to PNG/JPEG (ZIP), share sheet on phones, save back to the opened file where the browser allows it.
- **Undo/redo** for every edit, including form values and page operations.

## Honest limits
- Editing existing text covers the original line and draws new text in a matched standard or bundled font. The original glyphs remain in the file underneath. Use Redact to remove content.
- Protected PDFs: a file opened with its password, or one with only its author's restrictions, can be unlocked on the device (qpdf) and then edited and saved — the unlocked copy saves without protection unless a password is added again. A file whose open password you don't know stays shut: PDF Studio does not crack passwords.
- Characters outside the bundled fonts (for example CJK and emoji) may render as boxes in the saved file. The app warns when this happens.
- No OCR, no certificate-based digital signatures, no PDF/A conversion and no JavaScript form actions.

## Libraries (vendored, no CDN)
pdf.js 4.10.38 (Apache-2.0), pdf-lib 1.17 (MIT), @pdf-lib/fontkit (MIT), qpdf 12.2 compiled to WebAssembly (qpdf: Apache-2.0; build: @neslinesli93/qpdf-wasm, ISC) — runs in a worker on the device, loaded only for protect/unlock. Fonts: Arimo, Tinos, Cousine, Roboto, Montserrat, Merriweather, Source Code Pro (Apache-2.0); Open Sans, Lato, Oswald, Playfair Display, Patrick Hand, Caveat, Dancing Script, Great Vibes, Pacifico, Space Grotesk, IBM Plex Mono, Carlito, Caladea, Gelasio, Inter, Noto Sans, Source Sans 3, PT Sans, Libre Franklin, Jost, Poppins, Roboto Condensed, Comic Neue, EB Garamond, Crimson Pro, Lora, Inconsolata, Liberation (SIL OFL 1.1); DejaVu Sans (Bitstream Vera licence).

## Deploying
Serve the folder as-is (GitHub Pages root). When files change, bump `VERSION` in `sw.js` so installed copies update.

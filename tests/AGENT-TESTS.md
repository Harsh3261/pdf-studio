# Test plan for PDF Studio and PDF Vista

For the testing agents: **Gemini (Antigravity)** and **Muse (Saturday)**. Last section: a short iPhone list only Harsh can do.

| | PDF Studio | PDF Vista |
|---|---|---|
| Live site | https://harsh3261.github.io/pdf-studio/ | https://harsh3261.github.io/pdf-vista/ |
| Version under test | **3.12.0** | **1.18.0** |
| Repo | github.com/harsh3261/pdf-studio | github.com/harsh3261/pdf-vista |
| Look | Dark wine (damson) with champagne foil | Dark petrol teal with copper, hills at dusk on the start screen |
| Only here | – | Balloon / ISIR, Photo Report, QA stamps |

## 1. Your job and the rules

- **This round: section 2h only**, on PDF Studio, then stop and report. The full plan is for a later round.
- **Muse** (full round) tests the live sites in a real browser: sections 3 to 9, both apps.
- **Gemini** (full round) tests from the repos: section 10, then section 11 (attack tests).
- **Test only. Do not change code, commit, push or run `release.py`.** Report what you find.
- **Use only the sample files, or files you make yourself.** Never use a real ID, tax form, bank statement or company document, and never put one in a report.
- **Before you start**, check the version at the bottom of the start screen. If it is older than the table above, reload once and check again. Do not test an old version.
- Do every test at **390 × 844 (phone, touch on)** and **1280 × 800 (computer)** unless it says otherwise.
- A test passes only if **everything** under "Must be true" is true. "Mostly works" is a fail.
- If something fails, do it **three times** and write how many times it failed. A bug that comes and goes is still a bug.
- Keep the browser console open. Any red error is a fail, even if the screen looks fine. Ignore blocked requests to Google.

### How to report

One block per failure, nothing for passes except the totals at the end:

```
ID:        S-04
App:       Studio 3.5.0
Screen:    390 x 844, touch, Chrome 14x / Safari 26
Severity:  1 data loss or wrong file | 2 feature broken | 3 looks wrong | 4 wording
Steps:     1... 2... 3...
Expected:  ...
Got:       ...
How often: 3 of 3
Console:   exact error text, or "none"
Proof:     screenshot or saved file name
```

End with: `Studio: 00 passed, 00 failed, 00 not run` and the same for Vista. **Always say what you did not run and why.**

## 2. Test files

Already in the app: **From Link / Drive → Try a sample** (Text PDF, 5 pages; Form PDF; Word document). In the repos: `samples/`.

**Ready-made, all invented:** `tests/files/` in both repos, or https://harsh3261.github.io/pdf-studio/tests/files/ plus the name: `nine.pdf`, `locked.pdf`, `broken.pdf`, `photo-card.jpg`, `drawing.pdf`, `scanned-drawing.pdf` (no text layer), `scan-form.pdf` (a scanned form with a text layer), `wide-sheet.xlsx`, and one PDF with a very long name.

Make the others yourself:

| Name | What it is |
|---|---|
| `nine.pdf` | 9 pages, each with a big page number |
| `big.pdf` | 200 pages of text |
| `long-name` | any PDF named `Flight booking eTicket (ABC123) - a very long passenger name and route for the trip 2026.pdf` |
| `scan.pdf` | a page of printed text turned into a picture, saved as a PDF with no text layer |
| `photo-dark.jpg` | a paper page on a dark desk |
| `photo-white.jpg` | a **white page on a white desk**, with only a faint shadow |
| `photo-card.jpg` | a made-up card (a blue-green rectangle, 85.6 × 54 shape) on rough grey carpet |
| `locked.pdf` | any PDF with the password `test123` |
| `broken.pdf` | a PDF with its last 2,000 bytes cut off |

## 2b. Newest work: start here

Sample file, made up and safe: `tests/mixed-fonts.pdf` in both repos, or https://harsh3261.github.io/pdf-studio/tests/mixed-fonts.pdf

| ID | Do this | Must be true |
|---|---|---|
| N-01 | Edit text on "Part number HD-4417-B must be inspected before use." Type ` OK` at the end, save, reopen in another reader | The part number is still in the typewriter font, "inspected" still red and bold, the rest plain. No word appears twice |
| N-02 | Same line: choose only `HD-4417-B`, pick another font, then size 15 | Only that word changes. It stays chosen and the text stays open the whole time |
| N-03 | Edit "Section 4 Torque limits see drawing" | It opens as **one** line. "Section 4" stays larger, "see drawing" stays slanted |
| N-04 | Computer: click between letters, double-click a word and drag over a word in the mixed line | The cursor and the blue choice sit exactly on the letters |
| N-05 | Paragraph "The seal kit…" near the middle: make `traveller` size 22, save | Its line gets more room, the text below moves down, nothing overlaps |
| N-06 | Make the first mixed line so long that it wraps, then edit the line that was pushed down (first tap selects it, second tap opens it) | The pushed line still has its own fonts and sizes |
| N-07 | Add words to the paragraph at the **foot** of page 1 until it runs on to page 2 | The part on page 2 keeps its fonts and bold word, also in the saved file |
| N-08 | Find & replace `must be` with `has to be` | Only those words change. The other words keep their look |
| N-09 | After each of N-01 to N-08: Undo all the way, then Redo all the way | Back to the original, then exactly the same result again |
| N-10 | Watermark on a scanned page, a photo page and `scan.pdf`, once "Behind the text" and once "On top". Save, open in another reader | It shows on screen **and** in the saved file every time. Behind: the writing stays dark |
| N-11 | Phone: with a document, the scanner and a tool panel open, pull the screen down hard from the top, 10 times each | The page never reloads. Normal scrolling still works |
| N-12 | Make 3 edits, scan one page, then reload the page by hand at once | Everything comes back by itself, the new scan too, with "your work is back". No page appears twice |
| N-13 | Reload by hand and open another file in the same second | One document, not two mixed together |
| N-14 | Scan or pick photos of a spiral notebook, and of a page with a shadow across it | The edge follows the paper, not the shadow or the spiral. Report how many of 10 were right |
| N-15 | Scan 4 pages of the same notebook | All four pages come out the same size |
| N-16 | Both apps, light and dark, at 390 and 1280 px | The new colours are used everywhere. No leftover blue, no text that is hard to read |

## 2c. Round 2: the fixes, and what was skipped

**Not bugs, please do not report them again:**
- Save opens a panel first. A script must then press **Download** (`[data-act="save-download"]`).
- WebKit prints that it does not know `interactive-widget`. Chrome on Android needs it, Safari ignores it.
- **Page size** already marks the *other* size (A4 page: Letter), because it asks for the new size. The present size is in the line above.

Part 1, both agents, both apps. Was broken, must be right now:

| ID | Do this | Must be true |
|---|---|---|
| R-01 | Double tap **Delete page** fast, 5 times over. Also Delete in the Comments list, in the pages taken with the scanner, and on a selected item | One page or item goes each time, never two. A second tap after a second does delete the next one |
| R-02 | Two tabs of the same app: edit a file in tab 1, open and edit another file in tab 2. Reload tab 1, then tab 2 | Each gets its own work back. No "missing from the copy" |
| R-03 | Then close both tabs without saving and open the app | One is offered. After Restore or Discard, the other is offered the next time the start screen opens |
| R-04 | Add a sticky note, save with **Flatten comments** on. Open a new file, add a note, save, reopen | First save: it warns that the note's words are not in the copy. Second file: its note is there with its words |
| R-05 | Change one word in the Text PDF, save it, Compare with the original. Then change words on 3 pages | Only those words are listed. No whole lines, no page numbers |
| R-06 | Make a line wrap so the lines below move down. Look closely at 100%, 150% and 200% | The moved lines are as sharp and dark as the others, never doubled |
| R-07 | `photo-card.jpg` as **ID card**. Then your own photos of invented cards, small and large in the picture | The whole card is outlined, not the portrait on it. Report how many of 10 |
| R-08 | Cross two corners over, in the camera's Corners and in Adjust scan | It says the corners cross over, before you tap anything |
| R-09 | Save as `What "now"? 5/6`, then with a 250-letter name | It says which signs cannot be used and what the file will be called. No message runs off the screen |
| R-10 | Start reading text on a scanned page and press Undo at once | No "page 0". Search finds the words |
| R-11 | Start screen, Ctrl+K, type `ocr` | Searchable (OCR) is listed |
| R-12 | 320, 360 and 390 px, start screen and document | Every button at least 36 × 36 px |

Part 1b, both agents, both apps. New: editing a scanned form. File: `scan-form.pdf`

| ID | Do this | Must be true |
|---|---|---|
| E-01 | Edit text: tap any line | The **whole line** opens, not a piece of two or three words |
| E-02 | In the black band change "you being" to "certain people being", save | The sentence is a little narrower and stays in the band. Nothing else on the page moves or changes its font |
| E-03 | Find & replace `tenant` with `Occupant` | The new words look like the scan: same font, weight and slant ("Occupant's" slanted). The other words are untouched. "(TWB)" still has its round bracket |
| E-04 | Look at "Tenant is" after E-03 | It grew to the **left**. Its right end lines up with the lines below |
| E-05 | Tap the boxes under "First name", type `Samantha` | One letter in each box, same size as before. Every box line is still there |
| E-06 | Tap the boxes under "Phone number", type 20 digits | 13 fit, then it says the boxes are full |
| E-07 | E-02 to E-06, then Undo all the way, Redo all the way, save, reopen in another reader | The same each time |
| E-08 | Scan or photograph a real printed form you made up yourself, save it, reopen it, repeat E-01 to E-06 | Report what looks different from the scan around it, with a screenshot |

Part 2, **Gemini**:

| ID | Do this | Must be true |
|---|---|---|
| R-20 | **PDF Studio in WebKit** (Safari engine), 390 × 844, touch: N-01 to N-13, then R-01 to R-12 and E-01 to E-07. Use the container where WebKit ran for Vista | Same as in Chrome. **Nobody has run this yet** |
| R-21 | Vista in WebKit: N-02 to N-10, N-12, R-01 to R-12 | Same as in Chrome |
| R-22 | Update with work open: serve commit `091d78e` (Studio) or `394767f` (Vista), open a file, edit it, then serve the newest version at the same address and reload | The work comes back in the new version |
| R-23 | A-08 private window, A-09 full storage, A-05 with a 100 MB PDF, both apps | As written in section 11 |

Part 3, **Muse**:

| ID | Do this | Must be true |
|---|---|---|
| R-30 | Vista: 10 balloons on `drawing.pdf`, then on `scanned-drawing.pdf` while it is still being read | Report how many of 10 values are right in each. Nothing hangs |
| R-31 | Vista: place a balloon far from any number, then **Pick the text** and **tap** 10.00 once | 10.00 is filled in. No second balloon is placed |
| R-32 | `wide-sheet.xlsx` to PDF | All 26 columns are there, nothing cut off |
| R-33 | Merge with the long-named PDF from `tests/files/` | One neat row, the name cut with "…" |
| R-34 | N-12 again in Studio, with one tab, then with two | Work comes back each time |

## 2d. Round 3: careful reading and better scans

New in this version. Pictures for it in `tests/files/`: `blurred-page.jpg` (out of focus, poor light), `bent-page.jpg` (a page running into a spine), `finger-page.jpg` (fingers at both edges), `scanned-drawing.pdf`, `scan-form.pdf`. All invented.

Part 1, both agents, both apps:

| ID | Do this | Must be true |
|---|---|---|
| C-01 | Photos to PDF with `blurred-page.jpg`, then Searchable (OCR), **Careful reading off** | Reads as before. Nothing is downloaded. It offers to read the page again carefully |
| C-02 | The same page with **Careful reading on** | Gets 13 MB once, with a progress bar. At least 9 of 10 words right, 20418, $1,286.40 and 609.6 among them. `76.20`, written upwards, is found |
| C-03 | After C-02: **Check … doubtful words** | Each word is shown as a cut-out of the page, numbers first. Correct one, tap ✓, then Search finds the corrected word |
| C-04 | C-02 again after reloading with no connection | Works without the network |
| C-05 | Press **Stop** during the download, and during the reading | Stops at once. Reading again works |
| C-06 | Record the network while C-02 runs | Only the site's own address. No part of the page leaves the device |
| C-07 | Careful reading on a clean page (`scan-form.pdf` turned into a picture, or a page of your own) | No word gets worse than without it. Report any that does |
| C-08 | Edit text on the page read in C-02: tap a line, change a word, save, reopen | The line opens whole, the rest of the page is untouched |
| S-30 | Scan edges or Photos on `bent-page.jpg` | The lines of text come out straight. No dark dashes at the top or foot |
| S-31 | `finger-page.jpg` | Both fingers are gone, all the text is still there |
| S-32 | Your own photo of a page with a coloured logo or stamp right at its edge | The logo stays |
| S-33 | A blurred or shaken photo of a page | It says so, and offers to take it again (camera) or tells you (photo) |
| S-34 | Ten ordinary pages of your own making, flat and sharp | Come out exactly as before: nothing bent, nothing painted over. Report how many of 10 |

Part 2, **Gemini**, WebKit 26, 390 × 844, touch:

| ID | Do this | Must be true |
|---|---|---|
| W-01 | E-01 to E-07 again, 5 times each, tapping **at once** after the page opens | Every time as in Chrome: no “I” for a box line, white stays white on the black band, slanted words stay slanted |
| W-02 | C-01 to C-05 | Same as in Chrome. Write down the time for a page and the memory |
| W-03 | `phone-test.html` on the Studio site | Ends with “It works on this phone.” Report all its lines |

Part 3, **Muse**, Vista:

| ID | Do this | Must be true |
|---|---|---|
| M-01 | R-03 again: close with unsaved work, open | The “Unsaved work found” box is **seen**, in front of the hills, light and dark |
| M-02 | 10 balloons on `scanned-drawing.pdf`, three rounds, on and beside the dimensions | Report how many of 30 are right. 25.4 must never be 254 |
| M-03 | A 250-letter name in Save | The message wraps inside the panel |

## 2e. Round 4: balloons by themselves, smaller scans, tables to Excel, quick taps

New in PDF Studio 3.6.0 and PDF Vista 1.13.0. Files in `tests/files/`: `arm.pdf` (a typed drawing), `arm-scan.pdf` (the same scanned sideways, with 12 balloons made in another program). Everything on them is invented.

Part 1, both agents, both apps:

| ID | Do this | Must be true |
|---|---|---|
| Z-01 | A clean scan of printed text of your own (300 dpi): Export → Compress → **Scans**, then the same with **Strong** | Scans is smaller. Its letters are sharp at 400%. No letter or decimal point is missing. Coloured stamps and signatures keep their colour |
| Z-02 | A photograph (no text) with **Scans** | Still looks like the photograph, no blotches |
| Z-03 | The file from Z-01 opened in another reader (Chrome, Acrobat, Preview) | Looks the same, text that was searchable still is |
| T-01 | Photograph or tilt a printed table by about 1°, make it searchable with Careful reading, Export → Excel | Every row stays one row, each value in its column, no empty rows between the rows |
| T-02 | A page lying on its side, Careful reading, then copy all text | Every word once, in reading order |
| T-03 | A page with more than 60 doubtful words | The number on the button, in the panel and in the list agree |

Part 2, **Gemini**, WebKit 26, 390 × 844, touch:

| ID | Do this | Must be true |
|---|---|---|
| W-10 | `node tests/quicktap.mjs` against each live site with your WebKit (`PW=tests/e2e/webkit.mjs`), 10 rounds | All pass: white stays white on the black band, names and phone numbers open in their boxes, the reader is there without a connection |
| W-11 | C-04 as in your last report | Works after a reload without a connection |

Part 3, **Muse**, Vista:

| ID | Do this | Must be true |
|---|---|---|
| B-01 | `arm.pdf`: Balloon → **Suggest** | 13 are ticked: 4 dimensions, 4 part names, 5 ratings. Reference dimensions in ( ) are listed, not ticked. Title block and table are left out |
| B-02 | Add them, then Undo | 13 balloons, none on top of a dimension or of each other. One Undo removes all |
| B-03 | `arm-scan.pdf`: Suggest → **Take over 12 balloons** | 1 to 11 and 5a keep their number and place, and each has the right dimension, name or rating in the ISIR table |
| B-04 | Tap balloons by hand afterwards, move one, delete one | As before: the numbers close up |
| B-05 | A drawing of your own making, typed and as a scan | Report found, missed and wrong for each |

## 2f. Round 5: Word, long files, and what was fixed

New in PDF Studio 3.7.0 and PDF Vista 1.14.0. Files in `tests/files/`, all invented: `report.pdf` (3 pages with a header, "Page 2 of 3", a ruled table, a shaded table, a numbered list), `columns.pdf` (three columns), `long-scan.pdf` (60 scanned pages, no text), `many-doubts.pdf` (a poor scan full of numbers).

Part 1, both agents, both apps:

| ID | Do this | Must be true |
|---|---|---|
| D-01 | `report.pdf`: Export → Save as Word, open it in Word or LibreOffice | 3 pages. "Northfield Works … Pump handbook" and "Page 2 of 3" are Word's own header and footer (not repeated in the text), and the number counts by itself |
| D-02 | The same file | Both tables are real tables with every cell right. "After the table" is a heading of its own. The numbered list is a list |
| D-03 | `columns.pdf`: Save as Word | One page, three columns. The text reads down column 1 (to END1), then 2, then 3. Typing in column 1 pushes text on into column 2 |
| D-04 | A two-column PDF of your own, with a heading over both columns and a picture under them | Heading, columns, picture in that order, one Word page for each PDF page. Report anything out of order |
| L-01 | `long-scan.pdf`: open, jump to page 50, fling back to page 10 | The page it stops at shows within about 2 seconds. No page stays white |
| L-02 | The same file: Edit → **Edit text** | A message says the page in view and the next few are read. The first lines can be tapped within about 20 seconds. Turn to page 40: that page is read then |
| L-03 | The same file: turn one page, Save | Saved within a few seconds, 60 pages, all there when opened again |
| R-01 | `scan-form.pdf`: Compress → **Scans** (Z-01 of round 4) | The black band is clean: no second, smeared letters anywhere in it |
| R-02 | `many-doubts.pdf`: make it searchable with **Careful reading** (T-03 of round 4) | Well over 60 doubtful. The number on the button, in the panel and in the list agree, and "Show the other …" lists them all |

A job that takes longer than about 5 seconds ends with a box "Your file is ready" and a **Download** button, not with a download by itself: browsers drop downloads that come too long after the tap. That is by design.

Part 2, **Gemini**: `node tests/wordback.mjs`, `node tests/bigfile.mjs` and `node tests/layers.mjs` against both live sites. All must pass.

Part 3, **Muse**, Vista:

| ID | Do this | Must be true |
|---|---|---|
| R-03 | `drawing.pdf` and `scanned-drawing.pdf`: Balloon → Suggest | 10 dimensions. The title "BRACKET, SAMPLE - DWG …" is not ticked |
| R-04 | Open a balloon's sheet, delete that balloon | The sheet closes with it |

## 2g. Round 6: curled pages, tiny print, columns

New in PDF Studio 3.8.0–3.10.4 and PDF Vista 1.15.0–1.17.4. Files in `tests/files/`, invented: `bent-card.jpg` (a curled card in four columns on a brown floor), `tiny-print.jpg` (four columns of very small print).

Both agents, both apps:

| ID | Do this | Must be true |
|---|---|---|
| P-01 | Scan → Photos → `bent-card.jpg` | The card is found, its four corners on the card's corners. The result has straight sides, no brown at the edges, level lines, height : width about 1.52 |
| P-02 | The same, but drag the corners with the pointer well inside the card before Straighten | Only the part you framed is kept. The sides are not pulled out to the card's edge |
| P-03 | Your own sheet, curled on purpose, on a darker table. Three tries | Report for each: found or not, sides straight, lines level |
| P-04 | `photo-card.jpg` in Document mode and in ID card mode; then a flat sheet, a notebook page, a receipt | Straight sides, the picture on the card not wavy. Nothing bent that was straight |
| P-05 | `tiny-print.jpg` as a photo page → Searchable with **Careful reading** → Copy text | More than 6,000 words, read down column 1, then 2, 3, 4. No line runs across two columns. It may take 2 to 4 minutes on a computer without much power |
| P-06 | `report.pdf` page 2 printed or as a picture → Careful reading → Excel | The table's rows stay rows (a table is not read in columns) |
| P-07 | `scan-form.pdf`: Edit text, open a line, close it without typing, the same with the boxes, and with a paragraph of `report.pdf` | No dot beside the name, Undo stays off, Select all finds nothing, the saved file is unchanged there |
| P-08 | Change a line, close it, tap it once | It opens again with one tap |
| P-09 | On a phone-size screen, Edit text: tap small text so the big typing window opens, choose two words, tap green | The words turn green in the window and on the page, and the ring moves to the green dot (the ring itself keeps the app’s own colour: burgundy or champagne in Studio, orange in Vista). Choose other words: the ring leaves green |
| P-10 | Open `arm-scan.pdf`, Edit text, and press Save at once, while its text is still being read | The Save panel says the text of 1 page is still being read. Wait there: it then says all pages are read, and the saved file can be searched |
| P-11 | A PDF table with a line drawn between two of its columns (`node tests/cells.mjs` makes one: `/tmp/cells<port>/t.pdf`; any results sheet of your own will do): Edit text, tap one cell, colour it | Only that cell opens. Its neighbours stay where they were, the line between the columns is whole. With black words chosen the ring is on the black dot |
| P-12 | `signs.pdf` (its “<” is in another font than the numbers): Edit text, tap “< 0.01”, choose it all, tap red, then tap after the last digit | The number keeps its letters and its place, nothing of the old one shows under it, and the ring stays on red with nothing chosen |
| P-13 | `spaced.pdf`: Edit text, change 0.02 beside Birch to 0.03, 58.6 to 78.7, and TREES in the heading to BIRCH; save and open the file | Typed digits stand as far apart as the others and end at the same place; the 7 is in the same face as the other digits; the heading is still set wide |
| P-14 | Phone-size screen (393 wide), `report.pdf`, Edit text, tap “Purpose” | One row: size, B, I, U, four colours, any colour, •••. Nothing has to be pushed sideways, and no card about the font covers the page |
| P-15 | The same: tap •••, choose a font, tap ••• again; tap away from the text, then tap the text once with Select | The rest opens above the row, which does not move: ••• stays where it was tapped. It closes again, the text stays open meanwhile. Selected only: Edit text, Duplicate, Delete in a row of their own |
| P-16 | `missing-letters.pdf`, Edit text: in each of the first six lines select everything and type the first word of that line, then `FOR the quick brown fox jumps over the lazy dog` (a line that becomes two moves the ones below it down). In the last line type `> 0.02` | Every letter is a letter: no small boxes, nothing missing, real spaces between the words, and no line with its letters spread apart. `> 0.02` is in plain letters, not a typewriter's. Save, open the saved file: the same. A note that some letters come from a look-alike is right – these fonts have no F, j, x or z |
| P-17 | `table-line.pdf`, Edit text: change `Yew, gum plus Hazel` to `The quick brown fox jumps over the lazy dog and the old grey mare`, then `< 0.01` in the Chestnut row to `testing > 0.01` | Each row grows, all rows below move down together, and the upright line still runs from the Maple row to the Poplar row in one piece, equally dark. No specks of the old words. Save, open the saved file: the same |

Gemini also: `node tests/phonebar.mjs`, `node tests/spacing.mjs`, `node tests/cells.mjs`, `node tests/leftalone.mjs`, `node tests/bentpage.mjs`, `node tests/inkbox.mjs` and `node tests/shadowpage.mjs` against both apps. All must pass.

## 2h. Round 7: many photos, new scan filters, filter previews (PDF Studio 3.12.0 only)

Make the photos yourself. **Never use a real document.** Print or draw a page of invented words, photograph it, or make a 3024 × 4032 JPEG of a white page on a dark desk. You need 6 different ones, then copy them to reach the bigger numbers.

| ID | Do this | Must be true |
|---|---|---|
| F-01 | Start screen → Photos to PDF. Choose 6 photos. | "Reading photo 3 of 6…" counts up with a thin bar and a Stop button. Six cards appear. The top line gives the number of photos and the size of the PDF. |
| F-02 | Choose 50 photos, then 100, then 200. Write the seconds and the browser's memory for each. | No crash, no blank card, no blank page in the saved PDF. Page count = photo count. |
| F-03 | Choose 50 photos and press Stop near number 20. | It stops within 2 seconds. The photos already read are there and can be made into a PDF. |
| F-04 | Choose 5 photos and one file renamed to `.jpg` that is not a picture. | The bad file is named. The 5 good photos are added. |
| F-05 | Order: As picked, Oldest first, Newest first. Then the arrows and the bin on a card. | The order follows the date each photo was taken. The numbers on the cards stay right. |
| F-06 | With 50 photos added, do not scroll. | The Create button is on the screen. |
| F-07 | Pages → Clean scan, then create, with 6 photos of pages on a dark desk. | "Cleaning page 2 of 6…". Each page is cut out, straight, with white paper. No desk left at the edges. One Undo removes the whole batch if a document was already open. |
| F-08 | Scan document → Photos, choose 4 photos at once. | The Photos sheet opens with Clean scan already on. One photo alone still opens the corner screen. |
| F-09 | After F-07: Pages → Adjust scan on page 3 → Corners. | The whole photo is shown with its corners. Moving one changes only that page. |
| F-10 | Scan look and Adjust scan: look at the row of filters. | Ten small pictures of **your** page, each different. The chosen one has a foil edge. The large picture changes to match. |
| F-11 | Auto on a page with a hard shadow, yellow marker, a red stamp, pencil and a small photo. | Shadow gone. Marker, stamp and photo keep their colours. Pencil can still be read. |
| F-12 | Auto on a real photo with no page in it (a street, a plant). | It still looks like a photo. It is not turned white. |
| F-13 | Notes on lined paper written in blue, red and black. | The printed lines go. All three pen colours stay. |
| F-14 | Blueprint on light lines on a dark blue ground. | Dark lines on white paper. |
| F-15 | Grayscale and Black & white on a page with a shadow and a shaded table head. | No black patches where the shadow was. Every word can be read. |
| F-16 | Reload the page after making 20 photo pages, without saving. | The work comes back, or is offered back, with all 20 photos. |
| F-17 | 1280 × 800: open Photos to PDF from the start screen. | The tool names beside the sheet stay on one line. |
| F-18 | Open `phone-test.html` → How many photos at once? | It runs 10, 25, 50, 100, 200 and ends with a clear result. |

Also check three old things that this release touched: save and reopen a scanned page (Adjust scan must still work), edit a word on a scan, and compress a PDF made from 10 photos.

## 3. Scanner (test this hard)

Use a real camera if you have one. Otherwise: Scan document → the small picture icon → choose a photo.

| ID | Do this | Must be true |
|---|---|---|
| S-01 | Scan `photo-dark.jpg` | The four corners sit on the page's corners, within about 1% of the picture. The result is straight |
| S-02 | Scan `photo-white.jpg` | The page is found, not the whole picture. Take 10 different white-on-white photos and report how many of 10 were found |
| S-03 | Scan `photo-card.jpg` as **ID card** | The card is cut out of the carpet |
| S-04 | Point at an empty white desk, tiles, a wooden floor and a wall | No outline appears on any of them, and nothing is captured by itself |
| S-05 | Pick **Original**. Keep the page. Compare it with the photo | Same brightness and colours. Not duller, darker or greyer |
| S-06 | In the check step: **Adjust**, move Brightness to −60, keep. Take another photo | The second photo has **every slider at 0**. The first stays dark |
| S-07 | Move a slider, then tap **Original** | All sliders go back to 0 at once |
| S-08 | Move a slider, close the app fully, open it, scan again | Sliders are at 0 |
| S-09 | Take 5 pages | 5 small numbered pictures above the shutter, in order. Nothing overlaps the shutter or Done |
| S-10 | Tap small picture 2 | Page 2 opens large. "Page 2 of 5" on top |
| S-11 | Swipe left three times, fast, then back | Always lands on a whole page, never between two. The number and the marked small picture agree with the page shown |
| S-12 | In that view: **Corners**, drag the top two down to the middle, **Straighten** | Only the lower half is left. The page's shape changed, the text is not stretched |
| S-13 | **Corners** again | The **whole** photo is back with the corners where you left them |
| S-14 | **Corners → Cancel** | Nothing changed |
| S-15 | **Corners**, cross two corners over | Straighten is greyed out and says why |
| S-16 | **Delete** on the last page, then on all pages | The count goes down each time. With none left you are back at the camera, and the row is gone |
| S-17 | **All** → tap a picture | It opens large |
| S-18 | **Back to camera**, take one more | The new page is added at the end |
| S-19 | **Done**. Then Pages → **Adjust scan** → **Corners** → Straighten → **Apply** | The page changes. **Undo** brings the old one back, **Redo** the new one |
| S-20 | Adjust scan → Corners, then a different filter, then Apply | Both are applied together |
| S-21 | Draw a highlight on a scanned page, then change its corners | The highlight is still there and the app does not crash |
| S-22 | **Book**, two facing pages | Two separate pages, split at the fold |
| S-23 | **ID card**, front then back | Both on one Letter page. Printed at 100%, the card is 85.6 mm wide. Also with the back from **Photos**, and with Photos closed without choosing: the front is never lost |
| S-24 | **ID card**, front only, then Done | The front is kept as its own page, and you are told so |
| S-25 | Say **No** to camera permission | A clear message and a way to pick a photo. No blank screen |
| S-26 | Every filter once: Auto, Bright white, Colour pop, Whiteboard, Light text, Grayscale, Black & white, Original | Each stays readable. No white patches or black corners. Use a page with **colour** on it: on plain black text Auto, Bright white, Colour pop and Whiteboard look alike on purpose |
| S-27 | Take 30 pages in one go | No crash, no slowdown past 2 seconds a page. It saves |
| S-28 | Turn the phone sideways in the camera, the large view and Corners | Every button can still be reached |

## 4. Saving and sharing

| ID | Do this | Must be true |
|---|---|---|
| F-01 | Open Text PDF, add text, Save | One file. It opens in another PDF reader and the text is there |
| F-02 | iPhone or Android: Save → Save to Files | **Exactly one file.** No extra "text" file beside it |
| F-03 | `nine.pdf` → Split, every 1 page | It says "Makes 9 PDFs" **before** you split |
| F-04 | Phone: **Save 9 PDFs** | 9 PDFs in the folder you picked. No ZIP, no text file |
| F-05 | Phone: **One ZIP**. Computer: Split | One ZIP with 9 PDFs inside, all opening |
| F-06 | Split by ranges `1-3; 4-6; 7-9`, then `1-3; 20` | The first makes 3 PDFs. The second gives a clear error and makes nothing |
| F-07 | Export 3 pages as PNG at 300 dpi | 3 sharp pictures, right names, right pages |
| F-08 | Change something, then close without saving | It asks first |
| F-09 | Change something, kill the tab, open the app again | It offers your work back |
| F-10 | Save twice with the same name | Both work. The second has the newest changes |
| F-11 | Compress a photo-heavy PDF | Smaller, still readable, sizes shown are true |
| F-12 | Protect with a password, reopen in another reader | It asks for the password. A wrong one is refused |

## 5. Merge, pages and the pages panel

| ID | Do this | Must be true |
|---|---|---|
| M-01 | Merge: add 7 files, one with the long name | One neat row per file. No giant arrows. Long names cut with "…" |
| M-02 | Move rows up and down, remove one, Merge | The result is in exactly the order shown |
| M-03 | Merge a PDF, a photo and the Word sample | One PDF with all of them |
| M-04 | Phone: squares button in the top bar | All pages as small pictures, dropping from the top, with the page count |
| M-05 | Tap page 7 of `nine.pdf` | It goes to page 7 and the panel closes |
| M-06 | Phone: open a tab's tools, then the pages panel. Then the other way round | **Never both open at once** |
| M-07 | Phone with a Back button or gesture: open the pages panel, go Back | Only the panel closes. The document stays open |
| M-08 | Computer: open the panel, switch it between side and top, reload | Both layouts work and the choice is remembered |
| M-09 | `big.pdf`: open the panel, scroll to the end fast | Pictures appear within about a second. No freeze |
| M-10 | Reorder, rotate, duplicate and delete pages, then Undo all the way and Redo all the way | Exactly the same result at both ends |
| M-11 | Open 8 files including the long name, go to the start screen | **The start screen is not wider than the phone.** It does not slide sideways |

## 6. Editing text

| ID | Do this | Must be true |
|---|---|---|
| T-01 | Text PDF: Edit text, change one word, save, reopen | The new word is there, same font and size. Searching for the old word finds nothing |
| T-01b | A line with two fonts, two sizes or a coloured word in it: Edit text, type at the end, save, reopen | Every part keeps its own font, size and colour |
| T-01c | While typing, choose one word, then pick another font, then another size in the bar | Only that word changes. The word stays chosen and the text stays open. Undo brings it back |
| T-02 | Make a line much longer | The text below moves or the line wraps. Nothing overlaps |
| T-03 | Phone: Add text | **B, I and U can be seen** next to the font menu without scrolling |
| T-04 | Any colour row | The custom colour button has a **rainbow ring** and cannot be mistaken for black. It opens the colour chooser |
| T-05 | Type `Ø12.5 ±0.05 ⌖ ⏥ µm 45°`, save, reopen | Every symbol is right, on screen and in another reader. No boxes |
| T-06 | Type in Hindi, Gujarati, Arabic and Chinese, save, reopen | Letters joined correctly. Arabic runs right to left. Copied text matches what was typed |
| T-07 | `scan.pdf`: Edit text, **and at once tap "Read the text on this page"** | It finishes. It must **never** stay at "Reading page 1… 100%". Do it 10 times |
| T-08 | Retype a word on the scan | It looks like the scan: same weight, softness and colour. No white patch |
| T-09 | Find & replace a word used on many pages | Only the ticked ones change. Undo brings all back |
| T-10 | Find & redact a word, save | The word is **gone from the file**. Check with copy, search and a text extractor, not only by eye |

## 7. Comments, forms and signing

| ID | Do this | Must be true |
|---|---|---|
| C-01 | Highlight, underline, strike, note, draw, rectangle, circle, line, arrow, stamp: one of each. Save, reopen in another reader | All there, in the right place and colour |
| C-02 | Select several, move, align, delete, Undo | All move together. Undo restores all |
| C-03 | Form PDF: fill every field, save, reopen | Values kept, also in another reader |
| C-04 | Sign with the finger and place it. Try all four page rotations | Upright and where you put it |
| C-05 | Measure: set the scale from a known length, measure another | Within 1% |
| C-06 | Compare two versions with one word changed | Exactly that word is listed. Also with the other file from **Link / Drive** |

## 8. Converting

| ID | Do this | Must be true |
|---|---|---|
| X-01 | Word sample → PDF | Headings, tables, pictures and page breaks as in Word |
| X-02 | Text PDF → Word | Opens in Word without a repair message. Real text, not pictures |
| X-03 | A table PDF → Excel | Numbers are real numbers: `=SUM()` works on them. `7/16` becomes 0.4375 |
| X-04 | Excel → PDF with a wide sheet | Nothing cut off |
| X-05 | Batch: compress 10 files, one of them `broken.pdf` | 9 or 10 done, the bad one named, the rest not stopped |
| X-06 | Save as PDF/A, check with veraPDF | Passes as PDF/A-2b |

## 9. Vista only

| ID | Do this | Must be true |
|---|---|---|
| V-01 | Balloon 10 dimensions on a drawing | Numbered 1 to 10. The value read matches the drawing. Report how many of 10 were right |
| V-02 | The same on a **scanned** drawing, placing balloons while the page is still being read | Nothing hangs. All 10 finish |
| V-03 | Delete balloon 4, add one at the end | Numbering has no gaps or doubles |
| V-04 | Fill the ISIR table with one value out of tolerance | It is flagged. Work out pass or fail by hand for all 10 and compare |
| V-05 | Save the ISIR, reopen | Balloons and table are still there and can be edited |
| V-06 | Photo Report: 4 photos, marks and descriptions, Make PDF | As many per page as you chose (1 or 2), right order, text not cut off. Also with the photos added one at a time |
| V-07 | Photo Report at 1280 px | The first and last buttons of the bar are fully visible |
| V-08 | Each QA stamp once | Right words, readable after saving |

**Studio must not have** Balloon, ISIR, Photo Report or QA stamps anywhere, including in the tool search (Ctrl+K).

## 10. Gemini: run from the repos

```bash
git clone https://github.com/harsh3261/pdf-studio && git clone https://github.com/harsh3261/pdf-vista
cd pdf-studio        # then repeat in pdf-vista
cd tests/e2e && npm install && npx playwright install chromium && npx playwright test   # 10 tests, all must pass
```

The longer scripts are in `tests/*.mjs`. They contain paths beginning `/home/claude/deps/`: replace them with your own `node_modules` path in a **local copy** and do not commit that. Then:

```bash
python3 -m http.server 8080 &
export CHROME=/path/to/chrome
node tests/original.mjs   http://localhost:8080/   # Original looks like the preview, sliders start at 0
node tests/whitepage.mjs  http://localhost:8080/   # white page on white, and nothing found where there is none
node tests/pagestaken.mjs http://localhost:8080/   # small pictures, large view, Corners, the two phone panels
node tests/ocrtwice.mjs   http://localhost:8080/   # text reader never stuck
node tests/sharing.mjs    http://localhost:8080/   # no extra text file, Split, Merge rows
node tests/overview.mjs   http://localhost:8080/   # pages panel, long names in Recent
node tests/closing.mjs    http://localhost:8080/   # closing a file while it draws
```

Run one at a time. The camera scripts depend on timing: if one fails while the computer is busy, run it alone three times before reporting it.

**Checks to write yourself** (do not copy ours, a second opinion is the point):

| ID | Check | Must be true |
|---|---|---|
| G-01 | Every `icon('name')` in `js/` exists in `js/icons.js` | None missing |
| G-02 | Storage names | Studio: all start `pdfstudio`. Vista: all start `pdfvista`. None shared |
| G-03 | Every `navigator.share(` call | Passes **only** `files`. No `title`, `text` or `url` |
| G-04 | Every `?v=` link, `version.json` and `sw.js` | The same version everywhere |
| G-05 | Open both apps in **one browser**, change settings and Recent in one | The other does not change |
| G-06 | Record every network request while opening, editing, scanning, reading text and saving a file | Only the site's own address. **No file contents leave the device** |
| G-07 | Offline after one visit: open, edit, scan from a photo, read text, save | Everything works |
| G-08 | At 320, 360, 390, 430, 768, 900, 1024, 1280 and 1920 px, light and dark: start screen, document, every tab, every panel | Nothing wider than the screen, no button cut off, none overlapping, touch targets at least 36 px |
| G-09 | Contrast of every visible text, light and dark | At least 4.5 to 1 |
| G-10 | Keyboard only, no mouse: open, edit a line, save | Possible. The focused button is always visible |
| G-11 | Update from the version before to this one with an unsaved document open | It offers to reload and does not lose the work |
| G-12 | **Do this one first.** Safari engine (Playwright WebKit, 390 × 844, touch): section 2b, then sections 3 to 6 from photos. Harsh uses an iPhone and nobody has run this yet | Same results as in Chrome |

## 11. Attack tests (both agents)

Try to break it. Anything that loses work is severity 1.

| ID | Do this | Must be true |
|---|---|---|
| A-01 | Tap everything twice, very fast: Save, Split, Apply, Straighten, Delete | Nothing happens twice, nothing crashes |
| A-02 | Open a file and close it at once, 20 times. Open another while the first loads | No "Something went wrong" |
| A-03 | Press Undo while text is being read, while saving, and while a page is being straightened | No crash, no lost page |
| A-04 | Leave the app for 5 minutes in the middle of a scan, then come back | The pages are still there and the camera starts again |
| A-05 | `broken.pdf`, `locked.pdf`, an empty file, a photo renamed `.pdf`, a 100 MB PDF | A clear message each time. Never a blank screen |
| A-06 | File names with `# % & ? ' " / emoji` and 200 letters | They save, reopen and show correctly |
| A-07 | A PDF with pages of five different sizes and rotations: add text to each, save | Text is upright and in place on every page |
| A-08 | Private browsing | It works, and says if Recent cannot be kept |
| A-09 | Fill the storage, then open and save | Saving still works. Recent may be dropped, the document may not |
| A-10 | Scan 20 pages, change the corners of all 20, save, then measure memory | No steady climb. The browser does not reload the page by itself |

## 12. For Harsh: 15 checks on the iPhone

No agent can do these for you, because they need your phone's real camera.

1. Close both apps fully and open them again. The versions should be **3.5.0** and **1.12.0**.
2. Scan a page on **Original**. Does it look like what you saw in the camera?
3. Scan the **same white page on a white table** three times. Count how often it finds the page.
4. Scan a card on the carpet. Is the carpet gone?
5. Take 4 pages, tap a small picture and swipe through them.
6. Change one page's corners there. Change it again later with **Pages → Adjust scan → Corners**.
7. Change a slider on one photo. Is the next photo clean?
8. Save one PDF to Files. Is it the only new file?
9. Edit a word on a scan. Does the reading finish?
10. Open the pages panel while the tools are open. Does only one stay?
11. Edit a line, choose one word, change its font, then its size. Does the text stay open the whole time?
12. With a document open, pull the screen down hard. Does your work stay?

13. Open https://harsh3261.github.io/pdf-studio/phone-test.html and tap **Start the test**. Send the result with **Copy the result**.
14. Turn on **Careful reading** (Searchable text) and read one of your own notes. How many words are wrong?
15. Photograph a page of an open book. Do its lines come out straight?

Write down pass or fail, and take a screenshot of anything odd. Cover any personal details in the screenshot first.

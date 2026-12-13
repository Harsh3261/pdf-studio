// Stroke icons, 24×24 grid.
const P = {
  open: 'M3 7h6l2 2h10v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z M3 7V5a1 1 0 0 1 1-1h5l2 2',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', undo: 'M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3',
  save: 'M12 3v12 M7 10l5 5 5-5 M4 19h16', close: 'M6 6l12 12 M18 6 6 18',
  archive: 'M3 4h18v4H3z M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8 M10 12h4',
  ocrscan: 'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M20 16v3a1 1 0 0 1-1 1h-3 M8 20H5a1 1 0 0 1-1-1v-3 M8 10h8 M8 14h5',
  view: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  comment: 'M4 5h16v11H9l-5 4z', edit: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4', sign: 'M3 17c3-1 4-9 6-9s-1 9 2 9 3-4 5-4 1 3 5 3 M3 21h18',
  pages: 'M8 3h9l4 4v11H8z M4 7v14h11', export: 'M12 15V3 M7 8l5-5 5 5 M5 13v7h14v-7',
  hand: 'M8 13V6a1.5 1.5 0 0 1 3 0v5 M11 11V4.5a1.5 1.5 0 0 1 3 0V11 M14 11V6a1.5 1.5 0 0 1 3 0v7 M17 10a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-3-5a1.5 1.5 0 0 1 2.5-1.5L8 13',
  select: 'M5 3l13 8-6 1.5L9 19z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  ruler: 'M3 16 16 3l5 5L8 21z M7 12l2 2 M10 9l2 2 M13 6l2 2',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4', grid: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z',
  list: 'M8 6h12 M8 12h12 M8 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  highlight: 'M4 20h7 M14 4l6 6-7 7H7v-6z M10 8l6 6', underline: 'M7 4v7a5 5 0 0 0 10 0V4 M5 20h14', strike: 'M5 12h14 M16 6c-1-1.5-2.5-2-4-2-2.5 0-4 1.3-4 3 0 4 8 2.5 8 7 0 2-2 3.5-4.5 3.5-1.8 0-3.5-.8-4.5-2.3',
  note: 'M4 4h16v12h-7l-5 4v-4H4z M8 8h8 M8 12h5', ink: 'M3 18c4-8 6-11 8-11s0 8 3 8 3-6 7-6', rect: 'M4 6h16v12H4z', ellipse: 'M12 5c4.5 0 8 3.1 8 7s-3.5 7-8 7-8-3.1-8-7 3.5-7 8-7z',
  line: 'M5 19 19 5', arrow: 'M5 19 19 5 M10 5h9v9', stamp: 'M9 4h6l-1 7h5v4H5v-4h5z M5 19h14',
  edittext: 'M4 6V4h12v2 M10 4v14 M7 18h6 M15 20l5-5-2-2-5 5v2z', text: 'M5 6V4h14v2 M12 4v16 M9 20h6', image: 'M4 5h16v14H4z M4 16l5-5 4 4 2-2 5 5 M15 9h.01',
  whiteout: 'M4 6h16v12H4z M7 10h10 M7 14h6', redact: 'M3 6h18v5H3z M3 15h11', crop: 'M6 2v16h16 M2 6h16v16',
  fill: 'M4 6h16v4H4z M4 14h10v4H4z', initials: 'M5 18V6 M9 18V6l6 12V6 M19 18v.01', date: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
  check: 'M5 12l4.5 4.5L19 7', cross: 'M6 6l12 12 M18 6 6 18', dot: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  ftext: 'M3 7h18v10H3z M7 10v4', fmulti: 'M3 5h18v14H3z M6 9h9 M6 13h12', fcheck: 'M4 4h16v16H4z M8 12l3 3 5-6', fdrop: 'M3 7h18v10H3z M15 11l2 2 2-2', fsig: 'M3 6h18v12H3z M6 15c2-1 3-5 4-5s-1 5 1 5 2-2 3-2',
  rotl: 'M4 9a8 8 0 1 1 1 7 M4 4v5h5', rotr: 'M20 9a8 8 0 1 0-1 7 M20 4v5h-5', id: 'M3 6h18v12H3z M7 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M6 16c1-2 5-2 6 0 M14 10h4 M14 13h4', tune: 'M4 6h10 M18 6h2 M16 4v4 M4 12h4 M12 12h8 M10 10v4 M4 18h12 M20 18h0 M18 16v4', trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13',
  insert: 'M12 5v14 M5 12h14', blank: 'M6 3h9l4 4v14H6z M12 10v7 M8.5 13.5h7', extract: 'M6 3h9l4 4v14H6z M12 9v8 M9 14l3 3 3-3', split: 'M4 4h7v16H4z M13 4h7v16h-7z',
  copy: 'M8 8h12v12H8z M4 16V4h12', word: 'M6 3h9l4 4v14H6z M8.5 10l1.5 7 2-5 2 5 1.5-7', excel: 'M4 4h16v16H4z M4 9h16 M4 14h16 M10 4v16', down: 'M6 9l6 6 6-6', bookmark: 'M6 3h12v18l-6-5-6 5z', print: 'M7 9V3h10v6 M7 17H4v-7h16v7h-3 M7 14h10v7H7z', headfoot: 'M5 3h14v18H5z M8 6.5h8 M8 17.5h8 M9 11h6 M9 13.5h4', watermark: 'M5 3h14v18H5z M8 16 16 8 M9 9.5h2.5 M12.5 14.5H15', compare: 'M4 4h7v16H4z M13 4h7v16h-7 M15 9h3 M15 13h3 M6 9h3 M6 13h3 M12 2v20', font: 'M3 20 9 4h2l6 16 M5.6 14h8.8 M19 4v6 M16 7h6', share: 'M12 3v12 M7 7l5-4 5 4 M5 12v8h14v-8', compress: 'M4 4l6 6 M10 5v5H5 M20 20l-6-6 M14 19v-5h5 M20 4l-6 6 M14 5v5h5 M4 20l6-6 M10 19v-5H5',
  pngs: 'M4 5h16v14H4z M4 16l5-5 4 4 2-2 5 5', more: 'M5 12h.01 M12 12h.01 M19 12h.01', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', drag: 'M9 6h.01 M15 6h.01 M9 12h.01 M15 12h.01 M9 18h.01 M15 18h.01',
  marker: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M10.5 9.5 12.5 8v8', guide: 'M4 4h16v10H4z M4 17h16 M4 20h10 M8 9l2 2 4-4',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v6 M12 7.5h.01', scan: 'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M20 16v3a1 1 0 0 1-1 1h-3 M8 20H5a1 1 0 0 1-1-1v-3 M7 12h10', lock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3', unlock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2', duplicate: 'M8 8h12v12H8z M4 16V4h12',
};
export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || P.info}"/></svg>`;
}

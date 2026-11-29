// Font identification for "edit existing text": read the font name the PDF gives, say honestly what it is and what
// PDF Studio will type with. Four outcomes:
//   exact    – the same font is bundled: used as is
//   metric   – not bundled; a free twin with the same letter widths is (Calibri → Carlito, Arial → Arimo …)
//   near     – not bundled; the closest look-alike is used, and the app says so
//   guess    – a real name, but not one we know: nearest by its style (serif / sans / mono), say so
//   unknown  – the PDF only carries a made-up name (subset tag, "CIDFont+F1", "T3" …): can't be identified, user picks
import { FAMILIES } from './state.js?v=2.11.0';

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// [pattern on the normalised name, family, kind]; first match wins, so specific names come before general ones
const RULES = [
  [/^(arialnarrow|helveticanarrow|helveticacondensed|nimbussansnarrow|arimonarrow|liberationsansnarrow|bahnschrift|din(?!g)|dinpro|robotocondensed)/, 'roboto-condensed', 'near'],
  [/^(arimo|liberationsans)/, 'sans', 'exact'], [/^(tinos|liberationserif)/, 'serif', 'exact'], [/^(cousine|liberationmono)/, 'mono', 'exact'],
  [/^(arial(?!black|rounded|unicode)|helvetica(?!neue)|nimbussans|freesans|texgyreheros)/, 'sans', 'metric'],
  [/^(timesnewroman|times|nimbusroman|freeserif|texgyretermes)/, 'serif', 'metric'],
  [/^(couriernew|courier|nimbusmono|freemono|texgyrecursor)/, 'mono', 'metric'],
  [/^calibri/, 'carlito', 'metric'], [/^cambria(?!math)/, 'caladea', 'metric'], [/^georgia/, 'gelasio', 'metric'],
  [/^(comicsans|comicneue)/, 'comic-neue', 'near'],
  [/^(segoeui|segoe|helveticaneue|sfpro|sfui|sanfrancisco|systemui|aptos|arialunicode)/, 'inter', 'near'],
  [/^(verdana|tahoma|dejavusans|bitstreamvera|lucidasans|lucidagrande|opensans)/, 'noto-sans', 'near'],
  [/^(myriad|frutiger|sourcesanspro|corbel|candara)/, 'source-sans-3', 'near'],
  [/^(trebuchet|gillsans|ptsans|optima)/, 'pt-sans', 'near'],
  [/^(franklingothic|librefranklin|newsgothic)/, 'libre-franklin', 'near'],
  [/^(futura|centurygothic|avenir|twcen)/, 'jost', 'near'],
  [/^(gotham|proximanova)/, 'montserrat', 'near'],
  [/^(garamond|adobegaramond|ebgaramond|sabon|garamondpremier|stempelgaramond)/, 'eb-garamond', 'near'],
  [/^(minion|palatino|bookantiqua|pagella|texgyrepagella|constantia|bembo)/, 'crimson-pro', 'near'],
  [/^(bookman|centuryschoolbook|newcenturyschlbk|century|baskerville|librebaskerville)/, 'lora', 'near'],
  [/^(consolas|menlo|monaco|lucidaconsole|sfmono|dejavusansmono|andalemono|inconsolata)/, 'inconsolata', 'near'],
  [/^(brushscript|segoescript|lucidahandwriting|kunstler|edwardian)/, 'dancing-script', 'near'],
  [/^(inkfree|bradleyhand|segoeprint|chalkboard)/, 'patrick-hand', 'near'],
];
const SYMBOL = /^(symbol|zapfdingbats|dingbats|wingdings|webdings|mtextra|marlett|cambriamath|euclidsymbol|mathematicalpi)/;
// made-up names: what a PDF writer uses when it keeps no real font name
const UNNAMED = /^(f|t|c|r|ff|tt|ft|font|cidfont|type3|t3font|fnt|ps)?[_-]?\d+([_-]\d+)*$|^tt[0-9a-f]+o?\d*$|^g_d\d+_f\d+$|^(cidfont|font|type3|unnamed|unknown|noname|embedded)$/i;

export function prettyName(raw) {
  let n = String(raw || '').replace(/^[A-Z]{6}\+/, '').replace(/^CIDFont\+/i, '');
  n = n.replace(/(PSMT|MT|PS)(?=$|[-,])/g, '').replace(/[,_-]+/g, ' ');
  n = n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return n;
}
function styleOf(name, info) {
  const n = name.toLowerCase();
  const bold = !!(info?.bold || info?.black) || /bold|black|heavy|semibold|demibold|demi(?!light)|extrabold|ultra/.test(n);
  const italic = !!info?.italic || /italic|oblique|ital\b|it$/.test(n);
  return { bold, italic };
}
export function identifyFont(rawName, info = {}, styleFamily = '') {
  const raw = String(rawName || '');
  const stripped = raw.replace(/^[A-Z]{6}\+/, '').replace(/^CIDFont\+/i, '');
  const base = stripped.split(/[,]/)[0];
  const key = norm(base);
  const st = styleOf(stripped, info);
  const byStyle = info?.isMonospace || /mono|courier/i.test(styleFamily) ? 'mono' : (info?.isSerifFont || /serif/i.test(styleFamily)) && !/sans/i.test(styleFamily) ? 'serif' : 'sans';
  if (!key || UNNAMED.test(base.replace(/\s/g, '')) || /^[a-z]{1,3}\d{1,4}$/i.test(base) || key.length < 3) {
    return { kind: 'unknown', pdfName: stripped || raw || '(none)', shown: null, family: byStyle, ...st };
  }
  const shown = prettyName(stripped);
  if (SYMBOL.test(key)) return { kind: 'symbol', pdfName: stripped, shown, family: byStyle, ...st };
  // the same font bundled?
  for (const [k, f] of Object.entries(FAMILIES)) {
    if (!f.woff) continue;
    const fk = norm(f.css);
    if (key.startsWith(fk) && !(fk === 'roboto' && /^roboto(condensed|mono|slab)/.test(key)) && !(fk === 'inter' && key !== 'inter' && !/^inter(regular|bold|italic|medium|semi|light|display|v)/.test(key))) {
      return { kind: 'exact', pdfName: stripped, shown, family: k, ...st };
    }
  }
  for (const [re, fam, kind] of RULES) if (re.test(key) && FAMILIES[fam]) return { kind, pdfName: stripped, shown, family: fam, ...st };
  return { kind: 'guess', pdfName: stripped, shown, family: byStyle, ...st };
}
// One plain sentence for the item bar / toast.
export function describeFont(id, size) {
  const pt = size ? `${(Math.round(size * 2) / 2).toString()} pt` : '';
  const F = FAMILIES[id.family], use = F ? F.css : '';
  const sty = [id.bold && 'bold', id.italic && 'italic'].filter(Boolean).join(' ');
  switch (id.kind) {
    case 'exact': return `${id.shown}${sty && !/bold|italic/i.test(id.shown) ? ' ' + sty : ''}, ${pt} — bundled: exact match.`;
    case 'metric': return `${id.shown}, ${pt} — not bundled; using ${use}, its free twin with the same letter widths.`;
    case 'near': return `${id.shown}, ${pt} — not bundled; using the nearest match, ${use}.`;
    case 'guess': return `${id.shown}, ${pt} — not bundled and not one PDF Studio knows; using ${use} by its style. Pick another font if it looks off.`;
    case 'symbol': return `${id.shown}, ${pt} — a symbol font; using ${use}. Symbols may not match.`;
    default: return `This text's font can't be identified — the PDF only calls it “${id.pdfName}”. ${pt}. Pick the closest font.`;
  }
}
// Short form for the item bar.
export function shortFont(id, size) {
  const pt = size ? `${Math.round(size * 2) / 2} pt` : '', use = FAMILIES[id.family]?.css || '';
  switch (id.kind) {
    case 'exact': return `PDF font: ${id.shown} ${pt} · exact`;
    case 'metric': return `PDF font: ${id.shown} ${pt} → ${use} (same widths)`;
    case 'near': return `PDF font: ${id.shown} ${pt} → ${use} (nearest)`;
    case 'guess': return `PDF font: ${id.shown} ${pt} → ${use} (by style)`;
    case 'symbol': return `PDF font: ${id.shown} ${pt} (symbols)`;
    default: return `PDF font: unidentified (“${id.pdfName}”) ${pt} – pick one`;
  }
}

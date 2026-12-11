// Business cards (2.43.7): a card scanned or photographed as a page is read here, on this device (the same text
// recognition as for searchable scans), its details put in their fields – name, title, company, phones, email,
// website, address – for a look and a fix, then saved as a contact file (.vcf) the phone adds to its contacts.
import { el, $ } from './lib.js?v=2.45.5';
import { S } from './state.js?v=2.45.5';
import { openSheet, toast, busy, deliverFile } from './ui.js?v=2.45.5';
import { icon } from './icons.js?v=2.45.5';

const TITLE = /\b(manager|engineer|director|president|ceo|cfo|cto|coo|owner|founder|partner|sales|specialist|officer|technician|coordinator|lead|head|vp|vice|consultant|analyst|associate|representative|supervisor|administrator|developer|designer|architect|advisor|agent|broker|account|executive|assistant|inspector|quality|principal|chief)\b/i;
const COMPANY = /\b(inc|ltd|llc|llp|corp|corporation|company|co\.|group|technologies|technology|tech|industries|industrial|systems|solutions|services|manufacturing|labs?|studio|partners|associates|international|limited|gmbh|enterprises|hydraulics?|engineering)\b/i;
const STREET = /\b(\d+\s+\w+.*\b(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|way|lane|ln|cres|crescent|ct|court|pkwy|hwy|highway|suite|ste|unit|floor)\b|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\b[A-Z]{2}\s+\d{5}(-\d{4})?\b)/i;
// the card's lines (from the page's words) → its details
export function parseCard(lines) {
  const out = { name: '', title: '', company: '', phone: '', mobile: '', fax: '', email: '', web: '', address: '' };
  const L = lines.map(l => ({ ...l, t: l.t.replace(/\s+/g, ' ').trim() })).filter(l => l.t);
  const used = new Set();
  for (const l of L) {
    const em = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(l.t); if (em && !out.email) { out.email = em[0].toLowerCase(); used.add(l); }
    const wb = /\b((https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)*\.(com|ca|org|net|io|co|us|uk|de|in|biz|info)(\/\S*)?)\b/i.exec(l.t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/, ''));
    if (wb && !out.web) { out.web = wb[0].toLowerCase(); used.add(l); }
    for (const m of l.t.matchAll(/(?:\+?\d[\d\s().-]{8,}\d)(?:\s*(?:x|ext\.?)\s*\d+)?/gi)) {
      const digits = m[0].replace(/\D/g, ''); if (digits.length < 10 || digits.length > 15) continue;
      const before = l.t.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
      const k = /fax|\bf\b/.test(before) ? 'fax' : /mob|cell|\bm\b|\bc\b/.test(before) ? 'mobile' : 'phone';
      if (!out[k]) out[k] = m[0].trim(); else if (!out.mobile && k === 'phone') out.mobile = m[0].trim();
      used.add(l);
    }
  }
  for (const l of L) if (!used.has(l) && STREET.test(l.t)) { out.address = out.address ? out.address + ', ' + l.t : l.t; used.add(l); }
  const free = L.filter(l => !used.has(l));
  const nameLike = (t) => /^[A-Za-z][A-Za-z.'-]*(\s+[A-Za-z][A-Za-z.'-]*){1,3}$/.test(t) && !TITLE.test(t) && !COMPANY.test(t);
  // the name: the largest line that reads as a name
  const names = free.filter(l => nameLike(l.t)).sort((a, b) => b.h - a.h);
  if (names[0]) { out.name = names[0].t.replace(/\b([A-Z])([A-Z]+)\b/g, (m, a, b) => a + b.toLowerCase()); used.add(names[0]); }
  const ti = free.find(l => !used.has(l) && TITLE.test(l.t)); if (ti) { out.title = ti.t; used.add(ti); }
  const co = free.find(l => !used.has(l) && COMPANY.test(l.t)) || free.filter(l => !used.has(l) && /[A-Za-z]{3}/.test(l.t)).sort((a, b) => b.h - a.h)[0];
  if (co) { out.company = co.t; used.add(co); }
  if (!out.company && out.email) { const d = out.email.split('@')[1].split('.')[0]; if (!/gmail|outlook|hotmail|yahoo|icloud|live/.test(d)) out.company = d.charAt(0).toUpperCase() + d.slice(1); }
  return out;
}
const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
export function vcard(c) {
  const parts = c.name.trim().split(/\s+/), last = parts.length > 1 ? parts.pop() : '', first = parts.join(' ');
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(last)};${esc(first)};;;`, `FN:${esc(c.name)}`, c.company && `ORG:${esc(c.company)}`, c.title && `TITLE:${esc(c.title)}`,
    c.phone && `TEL;TYPE=WORK,VOICE:${c.phone}`, c.mobile && `TEL;TYPE=CELL:${c.mobile}`, c.fax && `TEL;TYPE=WORK,FAX:${c.fax}`, c.email && `EMAIL;TYPE=WORK:${c.email}`,
    c.web && `URL:${/^https?:/.test(c.web) ? c.web : 'https://' + c.web}`, c.address && `ADR;TYPE=WORK:;;${esc(c.address)};;;;`, 'END:VCARD'].filter(Boolean).join('\r\n') + '\r\n';
}
// read the page shown as a business card
export async function readCard(e) {
  const base = e?.objs?.find(o => o.base && o.type === 'image');
  if (!e || (!base && !e.ocr?.words?.length)) { toast('Business card: scan or photograph the card first (Scan page), then choose this on its page.', true); return; }
  let words = e.ocr?.words;
  if (!words?.length) {
    busy('Reading the card… (on this device)');
    try { const O = await import('./ocr.js?v=2.45.5'); words = (await O.readPage(e, () => { })).words; } catch (err) { busy(null); toast('The card could not be read: ' + (err.message || err), true); return; } finally { busy(null); }
  }
  const byLine = new Map(); for (const w of words) { if (!byLine.has(w.l)) byLine.set(w.l, []); byLine.get(w.l).push(w); }
  const lines = [...byLine.values()].map(ws => ({ t: ws.map(w => w.t).join(' '), h: Math.max(...ws.map(w => w.h)) }));
  const c = parseCard(lines);
  const F = [['name', 'Name'], ['title', 'Title'], ['company', 'Company'], ['phone', 'Phone'], ['mobile', 'Mobile'], ['fax', 'Fax'], ['email', 'Email'], ['web', 'Website'], ['address', 'Address']];
  openSheet('Business card', (b) => {
    const inputs = {};
    b.append(el('p', { class: 'hint', text: lines.length ? 'Read on this device – check each field (cards can be misread), then save the contact.' : 'No text could be read on this page – type the details.' }),
      el('div', { class: 'col bcard' }, ...F.map(([k, label]) => { const i = el('input', { class: 'field', value: c[k], 'data-card': k, 'aria-label': label, autocomplete: 'off', ...(k === 'email' ? { type: 'email' } : k === 'web' ? { type: 'url' } : /phone|mobile|fax/.test(k) ? { type: 'tel' } : {}) }); inputs[k] = i; return el('label', { class: 'bcard-row' }, el('span', { text: label }), i); })),
      el('div', { class: 'save-actions' }, el('button', { type: 'button', class: 'btn primary big wide', 'data-act': 'card-save', html: icon('check') + '<span>Save contact (.vcf)</span>', onclick: async () => {
        const v = Object.fromEntries(F.map(([k]) => [k, inputs[k].value.trim()]));
        if (!v.name && !v.company) { toast('Type a name or a company first.', true); inputs.name.focus(); return; }
        const text = vcard(v); S.lastCard = text;
        await deliverFile(new TextEncoder().encode(text), `${(v.name || v.company).replace(/[^\w .-]+/g, '').trim() || 'Contact'}.vcf`, 'text/vcard', 'Open it to add the contact to your phone.');
      } })));
  }, { kind: 'bcard' });
}

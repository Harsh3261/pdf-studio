// All pages at a glance + the bookmarks: a panel that drops from the top on a phone, and sits at the side or along the top on
// a computer (remembered).
import { S, onChange } from './state.js?v=3.10.3';
import { V } from './viewer.js?v=3.10.3';
import { $, el } from './lib.js?v=3.10.3';
import { toast } from './ui.js?v=3.10.3';
import { icon } from './icons.js?v=3.10.3';
import { thumb } from './panels.js?v=3.10.3';
import * as DocInfo from './docinfo.js?v=3.10.3';

let isOpen = false;
let tab = 'pages'; // 'pages' | 'bookmarks'
let io = null;
let scrollFn = null;
const phone = matchMedia('(max-width: 899px)'), DOCK = 'pdfstudio.pagesOnTop';
let onTop = false; try { onTop = localStorage.getItem(DOCK) === '1'; } catch { }
function dock() {
  const b = $('#sbDock'), label = onTop ? 'Move the pages to the side' : 'Move the pages to the top';
  $('#sidebar').classList.toggle('top', onTop); $('#main').classList.toggle('sb-top', onTop);
  if (b) { b.innerHTML = icon('sidebar'); b.classList.toggle('turn', !onTop); b.title = label; b.setAttribute('aria-label', label); }
}

export function initSidebar({ scrollToPage }) {
  scrollFn = scrollToPage;
  const btn = $('#btnSidebar'), closeB = $('#sbClose');
  if (!btn || !$('#sidebar')) return;
  const face = () => { btn.innerHTML = icon(phone.matches ? 'grid' : 'sidebar'); }; face(); phone.addEventListener('change', () => { face(); if (isOpen) renderSidebar(); }); dock();
  const db = $('#sbDock'); if (db) db.onclick = () => { onTop = !onTop; try { localStorage.setItem(DOCK, onTop ? '1' : '0'); } catch { } dock(); renderSidebar(); };
  $('#scroller').addEventListener('pointerdown', () => { if (isOpen && phone.matches) toggleSidebar(false); }, true); // (a tap on the page puts it away)
  if (closeB) closeB.innerHTML = icon('close');
  btn.onclick = () => toggleSidebar();
  if (closeB) closeB.onclick = () => toggleSidebar(false);
  document.querySelectorAll('#sidebar .sb-tab').forEach(b => {
    b.onclick = () => {
      tab = b.dataset.sb || 'pages';
      document.querySelectorAll('#sidebar .sb-tab').forEach(x => {
        const on = x === b;
        x.classList.toggle('on', on);
        x.setAttribute('aria-selected', String(on));
      });
      renderSidebar();
    };
  });
  onChange((kind) => {
    if (kind !== 'pages' && kind !== 'all') return;
    if (!S.pages.length && isOpen) toggleSidebar(false);
    else if (isOpen) renderSidebar();
  });
}

export function sidebarOpen() { return isOpen; }

export function toggleSidebar(force) {
  const sb = $('#sidebar'), main = $('#main'), btn = $('#btnSidebar');
  if (!sb || !main) return;
  const next = typeof force === 'boolean' ? force : !isOpen;
  if (next && !S.pages.length) return;
  isOpen = next;
  sb.hidden = !isOpen;
  main.classList.toggle('has-sb', isOpen);
  if (btn) btn.setAttribute('aria-pressed', String(isOpen));
  if (isOpen) renderSidebar();
  else if (io) { io.disconnect(); io = null; }
}

export function highlightSidebarPage(pi) {
  if (!isOpen || tab !== 'pages') return;
  const body = $('#sbBody'); if (!body) return;
  let active = null;
  body.querySelectorAll('.sb-thumb').forEach((n, i) => {
    const cur = i === pi;
    n.classList.toggle('cur', cur);
    if (cur) active = n;
  });
  if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

export async function renderSidebar() {
  const body = $('#sbBody'); if (!body || !isOpen) return;
  if (io) { io.disconnect(); io = null; }
  body.replaceChildren();
  { const c = $('#sbCount'), n = S.pages.length; if (c) c.textContent = n ? `${n} page${n > 1 ? 's' : ''}` : ''; }
  if (!S.pages.length) return;

  if (tab === 'pages') {
    const list = el('div', { class: 'sb-pages' });
    io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        io.unobserve(en.target);
        const key = en.target.dataset.key;
        const entry = S.pages.find(p => p.key === key);
        if (!entry) continue;
        thumb(entry, 156).then(url => {
          const box = en.target.querySelector('.sb-img');
          if (box && url) {
            box.replaceChildren(el('img', { src: url, alt: '' }));
          }
        }).catch(() => {});
      }
    }, { root: body, rootMargin: '240px' });

    S.pages.forEach((e, i) => {
      const btn = el('button', {
        type: 'button',
        class: 'sb-thumb' + (i === V.current ? ' cur' : ''),
        'data-key': e.key,
        'data-page': String(i),
        'aria-label': `Go to page ${i + 1}`,
        onclick: () => {
          scrollFn?.(i);
          highlightSidebarPage(i);
          if (phone.matches) toggleSidebar(false);
        }
      },
        el('div', { class: 'sb-img' }, el('span', { class: 'sb-ph', text: String(i + 1) })),
        el('span', { class: 'sb-num', text: String(i + 1) })
      );
      list.append(btn);
      io.observe(btn);
    });
    body.append(list);
    const curEl = list.querySelector('.sb-thumb.cur');
    if (curEl) curEl.scrollIntoView({ block: 'nearest' });
    return;
  }

  // Bookmarks tab
  body.append(el('p', { class: 'hint sb-hint', text: 'Loading bookmarks…' }));
  const items = await DocInfo.bookmarks();
  if (!isOpen || tab !== 'bookmarks') return;
  body.replaceChildren();
  if (!items.length) {
    body.append(el('p', { class: 'hint sb-hint', text: 'This PDF has no bookmarks. Use View → Bookmarks to add your own.' }));
    return;
  }
  const tree = el('div', { class: 'bm-tree sb-bm', role: 'tree' });
  const pageOf = (b) => b.target ? S.pages.findIndex(p => p.key === b.target.key) : -1;
  const draw = () => {
    tree.replaceChildren();
    const row = (bm, depth) => {
      const i = pageOf(bm), kids = bm.children?.length;
      const r = el('div', {
        class: 'bm-row',
        role: 'treeitem',
        'aria-level': depth + 1,
        'aria-expanded': kids ? String(!!bm.open) : null,
        style: `--d:${depth}`
      },
        kids
          ? el('button', { type: 'button', class: 'ib sm bm-tw', 'aria-label': bm.open ? 'Collapse' : 'Expand', html: icon(bm.open ? 'down' : 'right'), onclick: () => { bm.open = !bm.open; draw(); } })
          : el('span', { class: 'bm-tw' }),
        el('button', {
          type: 'button',
          class: 'bm-go' + (bm.bold ? ' b' : '') + (bm.italic ? ' i' : '') + (i < 0 && !bm.url ? ' dead' : ''),
          onclick: () => {
            if (bm.url) { DocInfo.followLink(null, { url: bm.url }); return; }
            if (i < 0) { toast('This bookmark has no page in this document.', true); return; }
            DocInfo.goTo(bm.target, false);
            if (phone.matches) toggleSidebar(false);
          }
        },
          el('span', { class: 'bm-t', text: bm.title }),
          el('span', { class: 'bm-p', text: bm.url ? 'link' : i >= 0 ? String(i + 1) : '–' })
        )
      );
      tree.append(r);
      if (kids && bm.open) for (const c of bm.children) row(c, depth + 1);
    };
    for (const bm of items) row(bm, 0);
  };
  draw();
  body.append(tree);
}

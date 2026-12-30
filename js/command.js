// Quick Command Palette (Ctrl/⌘+K) and Keyboard Shortcuts modal (?) for PDF Studio.
import { $, el } from './lib.js?v=3.14.0';
import { icon } from './icons.js?v=3.14.0';
import { modal, keepTab } from './ui.js?v=3.14.0';

const SYNONYMS = {
  '@ocr': 'searchable scan text reader tesseract recognise recognize read words',
  '@protect': 'password encrypt lock security aes',
  '@unlock': 'decrypt remove password restrictions',
  '@compress': 'shrink optimize reduce file size email',
  '@compare': 'diff revisions changes redline overlay',
  '@watermark': 'confidential draft stamp background',
  '@headfoot': 'header footer bates numbering page number',
  '@organize': 'reorder merge rearrange thumbnails pages',
  '@certsign': 'digital certificate p12 pfx signature',
  '@word': 'docx export convert microsoft',
  '@excel': 'xlsx spreadsheet table convert',
  '@pdfa': 'archive iso long term preservation',
  '@night': 'dark reading invert eye comfort night mode',
  '@spread': 'two page facing side by side book spread',
  '@duppage': 'duplicate clone copy page',
};

export function initCommandUI(ctx) {
  const pal = $('#cmdPal'), inp = $('#cmdInput'), list = $('#cmdList');
  let items = [], idx = 0, from = null;

  if ($('#btnCmd .cmd-ico')) $('#btnCmd .cmd-ico').innerHTML = icon('search');
  if ($('#cmdPalIco')) $('#cmdPalIco').innerHTML = icon('search');
  if ($('#cmdClose')) $('#cmdClose').innerHTML = icon('close');
  if ($('#cmdHint') && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)) {
    $('#cmdHint').textContent = '⌘K';
  }

  function buildItems() {
    const out = [];
    if (ctx.hasDocument()) {
      for (const tab of ctx.tabs) {
        for (const [t, label, ic] of tab.tools) {
          if (t === '-') continue;
          const isAct = t.startsWith('@');
          out.push({
            id: `${tab.id}:${t}`,
            label,
            sub: `${tab.label} ${isAct ? 'action' : 'tool'}`,
            tag: tab.label,
            ic,
            kw: `${label} ${tab.label} ${t.replace('@', '')} ${SYNONYMS[t] || ''}`.toLowerCase(),
            run: () => ctx.runTool(tab.id, t),
          });
        }
      }
      out.push(
        { id: 'act:save', label: 'Save PDF', sub: 'Download or save back to file', tag: 'Ctrl+S', ic: 'save', kw: 'save download export pdf', run: ctx.save },
        { id: 'act:rename', label: 'Rename file', sub: ctx.fileName() || 'Document', tag: 'File', ic: 'edit', kw: 'rename filename title', run: ctx.rename },
        { id: 'act:undo', label: 'Undo', sub: 'Revert last change', tag: 'Ctrl+Z', ic: 'undo', kw: 'undo revert back', run: ctx.undo },
        { id: 'act:redo', label: 'Redo', sub: 'Reapply undone change', tag: 'Ctrl+Shift+Z', ic: 'redo', kw: 'redo forward', run: ctx.redo },
        { id: 'act:home', label: 'Back to start screen', sub: 'Close current document', tag: 'File', ic: 'close', kw: 'close home start exit', run: ctx.home },
      );
    } else {
      for (const [id, label, sub, ic] of ctx.tiles) {
        out.push({
          id: `tile:${id}`,
          label,
          sub,
          tag: 'Start',
          ic,
          kw: `${label} ${sub} ${id}`.toLowerCase(),
          run: () => ctx.launchTile(id),
        });
      }
      // (typed for: the tools that work on an open document are found too, 3.3.1)
      const have = new Set(ctx.tiles.map(t => t[1].toLowerCase()));
      for (const tab of ctx.tabs) for (const [t, label, ic] of tab.tools) {
        if (!t.startsWith('@') || have.has(label.toLowerCase())) continue; have.add(label.toLowerCase());
        out.push({ id: `${tab.id}:${t}`, label, sub: `Open a file first – then it is under ${tab.label}`, tag: tab.label, ic, typed: true, kw: `${label} ${tab.label} ${t.replace('@', '')} ${SYNONYMS[t] || ''}`.toLowerCase(), run: () => ctx.open() });
      }
    }
    const isLight = ctx.currentTheme() === 'light';
    out.push(
      { id: 'act:open', label: 'Open file…', sub: 'PDF, Word (.docx), Excel (.xlsx), CSV or images', tag: 'Ctrl+O', ic: 'open', kw: 'open file load pdf word excel image', run: ctx.open },
      { id: 'act:theme', label: isLight ? 'Switch to dark' : 'Switch to light', sub: 'Change how the app looks', tag: 'Theme', ic: isLight ? 'moon' : 'sun', kw: 'theme dark light mode appearance color', run: ctx.toggleTheme },
      { id: 'act:shortcuts', label: 'Keyboard shortcuts', sub: 'View all keyboard shortcuts', tag: '?', ic: 'kbd', kw: 'keyboard shortcuts help keys hotkeys', run: openShortcuts },
    );
    return out;
  }

  function markActive() {
    if (!list) return;
    if (items[idx]) inp.setAttribute('aria-activedescendant', 'cmd-' + idx); else inp.removeAttribute('aria-activedescendant');
    [...list.children].forEach((node, i) => {
      const on = i === idx;
      node.classList.toggle('on', on);
      node.setAttribute('aria-selected', String(on));
      if (on) node.scrollIntoView({ block: 'nearest' });
    });
  }

  function render() {
    if (!list || !inp) return;
    const q = inp.value.trim().toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const all = buildItems();
    items = terms.length ? all.filter(it => terms.every(t => it.kw.includes(t))) : all.filter(it => !it.typed);
    if (idx >= items.length) idx = 0;
    if (!items.length) {
      inp.removeAttribute('aria-activedescendant'); list.replaceChildren(el('div', { class: 'cmd-empty', role: 'status', text: `No tools matching “${q}”.` }));
      return;
    }
    list.replaceChildren(...items.map((it, i) => {
      const b = el('button', {
        type: 'button', id: 'cmd-' + i, tabindex: '-1',
        class: 'cmd-item' + (i === idx ? ' on' : ''),
        role: 'option',
        'aria-selected': String(i === idx),
        html: icon(it.ic),
        onclick: () => { closePalette(true); it.run(); },
      }, el('span', { class: 'cmd-t' }, it.label, el('span', { class: 'cmd-sub', text: it.sub })), el('span', { class: 'cmd-tag', text: it.tag })); // (as text, 3.14.0: “sub” can be the file’s name, and a name with a tag in it was run)
      b.addEventListener('pointerenter', () => { idx = i; markActive(); });
      return b;
    }));
    markActive();
  }

  function openPalette() {
    if (!pal || !inp) return;
    from = document.activeElement; ctx.beforeOpen?.();
    pal.hidden = false;
    inp.value = '';
    idx = 0;
    render();
    requestAnimationFrame(() => inp.focus({ preventScroll: true }));
  }

  function closePalette(ran) { // (ran: a tool was picked – it takes the keyboard itself)
    if (!pal || pal.hidden) return;
    pal.hidden = true;
    if (ran !== true && from?.isConnected && from !== document.body && from.getClientRects().length && from.tagName === 'BUTTON') from.focus({ preventScroll: true });
  }

  function openShortcuts() {
    const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
    const m = isMac ? '⌘' : 'Ctrl';
    const rows = [
      ['Search tools', `${m} + K`],
      ['Open a file', `${m} + O`],
      ['Save PDF', `${m} + S`],
      ['Print', `${m} + P`],
      ['Search the text', `${m} + F`],
      ['Find & replace', `${m} + H`],
      ['Undo / Redo', `${m} + Z / ${m} + Shift + Z`],
      ['Copy / paste an item', `${m} + C / ${m} + V`],
      ['Paste a picture', `${m} + V`],
      ['Select several items to align or move', 'Shift + Click'],
      ['Duplicate selected item', `${m} + D`],
      ['Delete selected item', 'Delete / Backspace'],
      ['Nudge selected item (1 pt / 10 pt)', 'Arrows / Shift + Arrows'],
      ['Zoom in / out / Fit width', `${m} + + / - / 0`],
      ['Previous / Next page', 'PageUp / PageDown'],
      ['Edit text: next line / open it', 'Down / Enter'],
      ['Close panel or cancel tool', 'Esc'],
      ['Show keyboard shortcuts', '?'],
    ];
    const grid = el('div', { class: 'kbd-grid' });
    for (const [desc, keys] of rows) grid.append(el('span', { class: 'kbd-desc', text: desc }), el('kbd', { text: keys }));
    modal('Keyboard shortcuts', grid, [{ label: 'Close', primary: true, value: null }], { role: 'dialog' });
  }

  if ($('#btnCmd')) $('#btnCmd').onclick = openPalette;
  if ($('#cmdClose')) $('#cmdClose').onclick = closePalette;
  if (pal) { pal.addEventListener('click', (e) => { if (e.target === pal) closePalette(); }); pal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closePalette(); } else keepTab(e, pal); }); }
  if (inp) {
    inp.addEventListener('input', () => { idx = 0; render(); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { idx = (idx + 1) % items.length; markActive(); } return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { idx = (idx - 1 + items.length) % items.length; markActive(); } return; }
      if (e.key === 'Enter') { e.preventDefault(); const pick = items[idx]; if (pick) { closePalette(true); pick.run(); } }
    });
  }

  return { openPalette, closePalette, openShortcuts, isOpen: () => !!pal && !pal.hidden };
}

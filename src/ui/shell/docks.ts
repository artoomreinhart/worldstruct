// Docks that host the panels' slots: inspector (right), chronicle (bottom left), ledger window (modal).

import { h } from '../dom';
import { icon } from './icons';
import type { PanelSlots, Selection } from '../contract';
import type { Hud, LedgerApi } from './env';

export interface Docks {
  slots: PanelSlots;
  ledger: LedgerApi;
  /** Set once the panels are mounted. */
  setLedgerOpenHook(fn: (tab?: string) => void): void;
  onSelection(sel: Selection): void;
}

export function createDocks(hud: Hud): Docks {
  const { shell } = hud;

  // ---- inspector dock
  const inspectorSlot = h('div', { class: 'ws-slot ws-scroll ws-inspector-slot' });
  const inspector = h(
    'div',
    { class: 'ws-inspector ws-panel', style: 'display:none' },
    inspectorSlot,
  );

  // ---- chronicle dock
  const chronicleSlot = h('div', { class: 'ws-slot ws-scroll ws-chronicle-slot' });
  const collapse = h('button', { class: 'ws-btn ws-dock-btn', attrs: { 'aria-label': 'Collapse Chronicle' } }, icon('down', 16));
  const expand = h('button', { class: 'ws-btn ws-dock-btn', text: 'History', on: { click: () => hud.ledger.open('history') } });
  const headline = h('span', { class: 'ws-headline', text: hud.world.chronicle.at(-1)?.text ?? 'A new world begins' });
  hud.onDispose(hud.ctx.events.on('chronicle', entry => { if (entry.importance >= 2) headline.textContent = entry.text; }));
  const ticker = h('button', { class: 'ws-btn ws-ticker', attrs: { 'aria-label': 'Open Chronicle', 'aria-expanded': 'false' } },
    icon('scroll', 26), h('span', { class: 'ws-ticker-body' }, h('b', { text: 'Chronicle' }), headline));
  const chronicle = h(
    'div', { class: 'ws-chronicle ws-panel is-collapsed' }, ticker,
    h('div', { class: 'ws-dock-head' }, icon('scroll'), h('span', { class: 'ws-label', text: 'Chronicle' }),
      h('span', { class: 'ws-tb-spacer' }), expand, collapse),
    chronicleSlot,
  );
  function toggleChronicle(): void {
    const closed = chronicle.classList.toggle('is-collapsed');
    ticker.setAttribute('aria-expanded', String(!closed));
    hud.root.classList.toggle('has-chronicle', !closed);
    if (!closed) collapse.focus({ preventScroll: true });
    else ticker.focus({ preventScroll: true });
  }
  collapse.addEventListener('click', toggleChronicle);
  ticker.addEventListener('click', toggleChronicle);
  shell.tooltip(ticker, () => headline.textContent ?? 'Open Chronicle');
  shell.tooltip(expand, 'Read the full history');

  // ---- ledger window
  const ledgerSlot = h('div', { class: 'ws-slot ws-ledger-slot' });
  const layer = h(
    'div',
    { class: 'ws-ledger-layer', style: 'display:none' },
    h(
      'div',
      { class: 'ws-ledger ws-panel', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'World ledger' } },
      h(
        'div',
        { class: 'ws-panel-header' },
        h('span', { class: 'ws-modal-title', text: 'Ledger' }),
        h('span', { class: 'ws-tb-spacer' }),
        h('button', { class: 'ws-btn ws-btn-icon', text: '✕', attrs: { 'aria-label': 'Close ledger' }, on: { click: () => ledger.close() } }),
      ),
      ledgerSlot,
    ),
  );
  layer.addEventListener('pointerdown', (e) => {
    if (e.target === layer) ledger.close();
  });
  let openHook: (tab?: string) => void = () => {};
  let isOpen = false;
  let previousFocus: HTMLElement | null = null;
  const ledger: LedgerApi = {
    open(tab) {
      if (hud.menus.isOpen()) hud.menus.close();
      if (!isOpen) previousFocus = document.activeElement as HTMLElement | null;
      isOpen = true;
      hud.renderer.setInput({ blocked: true });
      layer.style.display = 'flex';
      layer.querySelector('button')?.focus({ preventScroll: true });
      try {
        openHook(tab);
      } catch (err) {
        console.error('[ui] ledger showLedger threw', err);
      }
    },
    close() {
      isOpen = false;
      layer.style.display = 'none';
      hud.renderer.setInput({ blocked: hud.menus.isOpen() });
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    },
    toggle: () => (isOpen ? ledger.close() : ledger.open()),
    isOpen: () => isOpen,
  };

  hud.root.append(inspector, chronicle, layer);
  hud.onDispose(() => {
    inspector.remove();
    chronicle.remove();
    layer.remove();
  });

  return {
    slots: { inspector: inspectorSlot, chronicle: chronicleSlot, ledger: ledgerSlot },
    ledger,
    setLedgerOpenHook: (fn) => (openHook = fn),
    onSelection(sel) {
      if (sel && ledger.isOpen()) ledger.close();
      if (sel && hud.root.clientWidth < 745 && !chronicle.classList.contains('is-collapsed')) toggleChronicle();
      inspector.classList.toggle('is-battle', sel?.type === 'entity' && sel.ref.type === 'battle');
      inspector.style.display = sel ? '' : 'none';
      hud.root.classList.toggle('has-inspector', !!sel);
    },
  };
}

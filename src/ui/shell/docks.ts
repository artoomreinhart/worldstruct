// Docks that host the panels' slots: inspector (right), chronicle (bottom left), ledger window (modal).

import { h } from '../dom';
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
    h(
      'div',
      { class: 'ws-dock-head' },
      h('span', { class: 'ws-label', text: 'Inspector' }),
      h('button', { class: 'ws-btn ws-btn-icon ws-dock-btn', text: '✕', on: { click: () => shell.select(null) } }),
    ),
    inspectorSlot,
  );

  // ---- chronicle dock
  const chronicleSlot = h('div', { class: 'ws-slot ws-scroll ws-chronicle-slot' });
  const collapse = h('button', { class: 'ws-btn ws-btn-icon ws-dock-btn', text: '▾' });
  const expand = h('button', { class: 'ws-btn ws-btn-icon ws-dock-btn', text: '⤢', on: { click: () => hud.ledger.open('history') } });
  const chronicle = h(
    'div',
    { class: 'ws-chronicle ws-panel' },
    h('div', { class: 'ws-dock-head' }, h('span', { class: 'ws-label', text: 'Chronicle' }), h('span', { class: 'ws-tb-spacer' }), expand, collapse),
    chronicleSlot,
  );
  collapse.addEventListener('click', () => {
    const c = chronicle.classList.toggle('is-collapsed');
    collapse.textContent = c ? '▴' : '▾';
  });
  shell.tooltip(collapse, 'Collapse / expand the chronicle');
  shell.tooltip(expand, 'Open the full chronicle in the ledger');

  // ---- ledger window
  const ledgerSlot = h('div', { class: 'ws-slot ws-ledger-slot' });
  const layer = h(
    'div',
    { class: 'ws-ledger-layer', style: 'display:none' },
    h(
      'div',
      { class: 'ws-ledger ws-panel' },
      h(
        'div',
        { class: 'ws-panel-header' },
        h('span', { class: 'ws-modal-title', text: 'Ledger' }),
        h('span', { class: 'ws-tb-spacer' }),
        h('button', { class: 'ws-btn ws-btn-icon', text: '✕', on: { click: () => ledger.close() } }),
      ),
      ledgerSlot,
    ),
  );
  layer.addEventListener('pointerdown', (e) => {
    if (e.target === layer) ledger.close();
  });
  let openHook: (tab?: string) => void = () => {};
  let isOpen = false;
  const ledger: LedgerApi = {
    open(tab) {
      if (hud.menus.isOpen()) hud.menus.close();
      isOpen = true;
      layer.style.display = 'flex';
      try {
        openHook(tab);
      } catch (err) {
        console.error('[ui] ledger showLedger threw', err);
      }
    },
    close() {
      isOpen = false;
      layer.style.display = 'none';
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
      inspector.style.display = sel ? '' : 'none';
    },
  };
}

// UI entry: builds the HUD shell (src/ui/shell/**) and hands slots to the information panels (src/ui/panels/**).

import type { App, UiHandle } from '../core/app';
import { h } from './dom';
import type { PanelsHandle } from './contract';
import { mountPanels } from './panels';
import { applyDevParams, installErrorOverlay } from './shell/dev';
import { createDocks } from './shell/docks';
import { isTyping, type Hud } from './shell/env';
import { createBattles } from './shell/battles';
import { installFakeBattle, type FakeBattle } from './shell/fakebattle';
import { createMenus } from './shell/menus';
import { createMinimap } from './shell/minimap';
import { createShell } from './shell/shell';
import { setupPresentation } from './shell/preferences';
import { createNavigation, excludePanels, trapTab } from './shell/navigation';
import { createStatus } from './shell/status';
import { createToasts } from './shell/toasts';
import { createToolbar } from './shell/toolbar';
import { createTools } from './shell/tools';
import { createTooltips } from './shell/tooltip';
import { createTopbar } from './shell/topbar';
import './theme.css';
import './shell/shell.css';
import './shell/battles.css';
import './shell/hud.css';

const SLOW_TICK = 0.25; // seconds between refreshes of the numbers
const AUTOSAVE_TICKS = 3600; // 10 in-game years

export function mountUI(root: HTMLElement, app: App): UiHandle {
  const ctx = app.ctx;
  const world = ctx.world;
  const renderer = ctx.renderer!;
  const rootEl = h('div', { class: 'ws-root' });
  root.appendChild(rootEl);

  const cleanups: Array<() => void> = [];
  const hud = {
    app,
    ctx,
    world,
    renderer,
    root: rootEl,
    listen(target: EventTarget, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions | boolean) {
      target.addEventListener(type, fn, opts);
      cleanups.push(() => target.removeEventListener(type, fn, opts));
    },
    onDispose(fn: () => void) {
      cleanups.push(fn);
    },
    flashPower() {
      topbar.flashPower();
    },
    refresh() {
      minimap.invalidate();
      slow();
    },
  } as unknown as Hud;

  installErrorOverlay(rootEl, hud);
  const tips = createTooltips(hud);
  const toasts = createToasts(hud);
  hud.shell = createShell(hud, toasts, tips);
  hud.presentation = setupPresentation(hud);
  hud.tools = createTools(hud, toasts);
  const menus = createMenus(hud);
  hud.menus = menus;
  const docks = createDocks(hud);
  hud.ledger = docks.ledger;

  const topbar = createTopbar(hud);
  const minimap = createMinimap(hud);
  const toolbar = createToolbar(hud);
  const status = createStatus(hud);
  const navigation = createNavigation(hud);
  hud.battles = createBattles(hud, toasts);
  let fake: FakeBattle | null = null;
  try {
    fake = installFakeBattle(hud.ctx, hud.shell);
  } catch (err) {
    console.error('[ui] fake battle failed', err);
  }
  // menus/modal layers must sit above the HUD in DOM order
  hud.root.appendChild(hud.root.querySelector('.ws-ledger-layer')!);
  hud.root.appendChild(hud.root.querySelector('.ws-modal-layer')!);
  hud.root.appendChild(hud.root.querySelector('.ws-toasts')!);

  // ---- panels
  let panels: PanelsHandle | null = null;
  try {
    panels = mountPanels(hud.shell, docks.slots);
  } catch (err) {
    console.error('[ui] mountPanels failed', err);
    hud.shell.toast('The information panels failed to load.', 'bad');
  }
  docks.setLedgerOpenHook((tab) => panels?.showLedger(tab));
  hud.onDispose(() => {
    try {
      panels?.dispose();
    } catch (err) {
      console.error('[ui] panels dispose failed', err);
    }
  });
  hud.onDispose(
    hud.shell.onSelection((sel) => {
      docks.onSelection(sel);
    }),
  );

  // ---- keyboard
  hud.listen(window, 'keydown', (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab' && (menus.isOpen() || docks.ledger.isOpen())) return trapTab(hud, e);
    if (rootEl.hidden && navigation.shortcut(e)) return;
    if (e.key === 'Escape') {
      if (isTyping(e.target)) (e.target as HTMLElement).blur();
      e.preventDefault();
      if (menus.escape() || topbar.escape()) return;
      if (docks.ledger.isOpen()) return docks.ledger.close();
      if (hud.tools.armed()) return hud.tools.arm(null);
      if (toolbar.collapse() || hud.battles.escape()) return;
      if (hud.shell.selection()) return hud.shell.select(null);
      return menus.open('main');
    }
    if (isTyping(e.target) || menus.isOpen()) return;
    if (docks.ledger.isOpen() && e.code !== 'KeyL') return;
    if (navigation.shortcut(e)) {
      e.preventDefault();
      topbar.escape();
      return;
    }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) {
      if (!e.repeat) topbar.setSpeed(Number(digit[1]));
      return;
    }
    switch (e.code) {
      case 'Space': {
        const a = document.activeElement as HTMLElement | null;
        if (a && a.tagName === 'BUTTON') a.blur();
        e.preventDefault();
        if (!e.repeat) topbar.togglePause();
        break;
      }
      case 'KeyM':
        if (!e.repeat) {
          topbar.cycleMap();
          minimap.invalidate();
        }
        break;
      case 'KeyL':
        if (!e.repeat) docks.ledger.toggle();
        break;
      case 'KeyB':
        if (!e.repeat) {
          if (hud.battles.watching() !== null) hud.battles.stop();
          else if (!hud.battles.watchLargest()) {
            if (app.stageBattle) menus.open('sandbox');
            else hud.shell.toast('No battle is being fought right now.', 'info');
          }
        }
        break;
      case 'BracketLeft':
        hud.tools.setRadius(hud.tools.radius() - 1);
        break;
      case 'BracketRight':
        hud.tools.setRadius(hud.tools.radius() + 1);
        break;
    }
  });

  // ---- slow refresh + autosave
  let slowT = 0;
  let pulseT = 0;
  let lastDecade = Math.floor(world.tick / AUTOSAVE_TICKS);
  let saving = false;
  function slow(): void {
    topbar.refresh();
    toolbar.refresh();
    minimap.refresh();
    hud.battles.refresh();
    hud.presentation.tick();
    const decade = Math.floor(world.tick / AUTOSAVE_TICKS);
    if (decade > lastDecade && !saving) {
      lastDecade = decade;
      saving = true;
      app
        .save('autosave')
        .catch(() => hud.shell.toast('Autosave failed. Check available browser storage and try a manual save.', 'bad'))
        .finally(() => (saving = false));
    }
  }
  slow();

  // ---- dev params / first run
  const devOpened = applyDevParams(hud, (tab) => docks.ledger.open(tab));
  if (!devOpened && !new URLSearchParams(location.search).has('nowelcome')) menus.welcomeIfFirstRun();
  excludePanels(hud);

  return {
    update(dt) {
      hud.tools.update(dt);
      fake?.update(app.getSpeed() === 0 ? 0 : dt);
      hud.battles.update(dt);
      pulseT += dt;
      if (pulseT >= 0.15) {
        pulseT = 0;
        for (const b of world.battles.values()) {
          if (b.endTick === null) {
            minimap.overlay();
            break;
          }
        }
      }
      status.update(dt);
      tips.update(dt);
      try {
        panels?.update(dt);
      } catch (err) {
        console.error('[ui] panels update failed', err);
      }
      slowT += dt;
      if (slowT >= SLOW_TICK) {
        slowT = 0;
        slow();
      }
    },
    dispose() {
      for (let i = cleanups.length - 1; i >= 0; i--) {
        try {
          cleanups[i]();
        } catch (err) {
          console.error('[ui] cleanup failed', err);
        }
      }
      cleanups.length = 0;
      rootEl.remove();
    },
  };
}

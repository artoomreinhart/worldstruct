// ============================================================================
// Contract between the UI shell (src/ui/index.ts + src/ui/shell/**) and the
// information panels (src/ui/panels/**). Shared look: src/ui/theme.css.
// Shared DOM helper: src/ui/dom.ts.
//
// Screen layout (all owned by the shell; the map canvas is underneath):
//   top bar        menu, world name, date + speed controls, divine power meter, world stats,
//                  map-mode buttons, ledger/chronicle toggles
//   bottom centre  god-power toolbar (category tabs, power buttons, brush size)
//   right dock     INSPECTOR slot (~340px wide, full height under the top bar, collapsible)
//   bottom left    CHRONICLE slot (~380 x 240px feed, collapsible)
//   top left       minimap
//   modal layer    menus (new world / save / load / help) and the LEDGER window slot
//   top centre     toasts, and (while watching a battle) the watch bar
//   under topbar   battle tray (right of the minimap)
// ============================================================================

import type { Ctx } from '../core/api';
import type { App } from '../core/app';
import type { EntityRef, Id, TilePos } from '../core/types';

export type Selection =
  | { type: 'tile'; x: number; y: number }
  | { type: 'entity'; ref: EntityRef }
  | null;

export type ToastTone = 'info' | 'good' | 'bad' | 'divine';

/** Services the shell provides to the panels. */
export interface UiShell {
  readonly app: App;
  readonly ctx: Ctx;
  selection(): Selection;
  /**
   * Select a tile or entity (null clears): updates the inspector and the renderer highlight.
   * `focus: true` also pans the camera there. Panels call this for every in-text entity link.
   */
  select(sel: Selection, opts?: { focus?: boolean }): void;
  /** Subscribe to selection changes; returns an unsubscribe function. */
  onSelection(cb: (sel: Selection) => void): () => void;
  /**
   * Where an entity is on the map: settlement tile; realm capital; a character's realm capital;
   * army/unit position; a culture's/religion's largest settlement (or origin). Null if nowhere.
   */
  locate(ref: EntityRef): TilePos | null;
  /** Pan the camera to an entity without changing the selection. */
  focus(ref: EntityRef): void;
  /**
   * Use a god power on an explicit entity (inspector action buttons such as "Smite", "Bless",
   * "Incite war with…"). The shell resolves a tile for it, calls powers.use and toasts the result.
   */
  usePower(powerId: string, ref: EntityRef, ref2?: EntityRef): boolean;
  toast(text: string, tone?: ToastTone): void;
  /** Show the ledger window (optionally on a given tab id) / the full chronicle. */
  openLedger(tab?: string): void;
  /** Attach a hover tooltip (plain text, or a function evaluated on show returning text or a node). */
  tooltip(el: HTMLElement, content: string | (() => string | HTMLElement)): void;
  /** Watch mode for tactical battles (optional: absent in the panels dev harness). */
  watchBattle?(id: Id): void;
  followRegiment?(id: Id): void;
  /** Leave watch mode (also dismisses a result card). */
  stopWatching?(): void;
  /** Battle currently being watched, or null. */
  watchingBattle?(): Id | null;
}

/** DOM containers the shell hands to the panels. Each is an empty, sized, scroll-capable element. */
export interface PanelSlots {
  inspector: HTMLElement;
  chronicle: HTMLElement;
  ledger: HTMLElement;
}

/** Returned by `mountPanels` (src/ui/panels/index.ts). */
export interface PanelsHandle {
  /** Called every animation frame; throttle your own refreshes (e.g. 4x per second). */
  update(dt: number): void;
  /** The shell opened the ledger window; switch to this tab if given. */
  showLedger(tab?: string): void;
  dispose(): void;
}

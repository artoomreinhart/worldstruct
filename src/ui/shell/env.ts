// Shared plumbing for the shell parts: one `Hud` object passed to every part.

import type { Ctx, PowerCategory, RendererApi } from '../../core/api';
import type { App } from '../../core/app';
import type { TilePos, World } from '../../core/types';
import type { Presentation } from './preferences';
import type { UiShell } from '../contract';

export type MenuKind = 'sandbox' | 'trial' | 'main' | 'newworld' | 'earth' | 'save' | 'load' | 'help' | 'welcome' | 'find' | 'settings';

export interface ToolsApi {
  armed(): string | null;
  arm(id: string | null): void;
  radius(): number;
  setRadius(r: number): void;
  /** Subscribe to armed-power / radius changes. */
  onChange(cb: () => void): void;
  hover(): TilePos | null;
  update(dt: number): void;
}

export interface MenusApi {
  open(kind: MenuKind): void;
  close(): void;
  isOpen(): boolean;
  /** Esc pressed: goes back / closes. Returns true if a menu consumed it. */
  escape(): boolean;
  /** Put the speed back to what it was before the first modal opened (call before newGame/load). */
  restoreSpeed(): void;
}

export interface LedgerApi {
  open(tab?: string): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
}

export interface BattlesApi {
  /** Enter watch mode on a battle (switching target if already watching). */
  watch(id: number): void;
  /** In Watch mode, pick a drawn regiment or follow one from the roster. */
  pick(clientX: number, clientY: number): boolean;
  track(regiment: number): void;
  pan(): void;
  /** Watch the largest active battle; false if none. */
  watchLargest(): boolean;
  /** Leave watch mode (restores speed/zoom/selection, always clears the watch speed). */
  stop(): void;
  watching(): number | null;
  /** True while the slow-motion override is on. */
  slowActive(): boolean;
  /** The player picked a normal speed (button / key): leave slow motion but keep the watch bar. */
  speedChosen(index: number): void;
  /** Esc: returns true if it ended watch mode. */
  escape(): boolean;
  /** Per-frame (smooth camera follow, result timer). */
  update(dt: number): void;
  /** 4 Hz refresh (tray, bar). */
  refresh(): void;
}

export interface Hud {
  app: App;
  ctx: Ctx;
  world: World;
  renderer: RendererApi;
  shell: UiShell;
  root: HTMLElement;
  /** Add a listener that is removed on dispose. */
  listen(target: EventTarget, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions | boolean): void;
  /** Register a function to run on dispose. */
  onDispose(fn: () => void): void;
  presentation: Presentation;
  tools: ToolsApi;
  menus: MenusApi;
  ledger: LedgerApi;
  battles: BattlesApi;
  /** Flash the divine power meter (an unaffordable power was tried). */
  flashPower(): void;
  /** Re-read all the 4 Hz numbers right now. */
  refresh(): void;
}

export const CATEGORY_META: Record<string, { icon: string; label: string; color: number }> = {
  terrain: { icon: '⛰️', label: 'Terrain', color: 0xc9a063 },
  nature: { icon: '🌲', label: 'Nature', color: 0x7fc96b },
  life: { icon: '🧑‍🤝‍🧑', label: 'Life', color: 0xf0d27a },
  bless: { icon: '✨', label: 'Bless', color: 0x8fd3ff },
  wrath: { icon: '⚡', label: 'Wrath', color: 0xe0604f },
  fate: { icon: '📜', label: 'Fate', color: 0xc69cf0 },
};
export const CATEGORY_ORDER: PowerCategory[] = ['terrain', 'nature', 'life', 'bless', 'wrath', 'fate'];

export const cssColor = (c: number): string => '#' + c.toString(16).padStart(6, '0');

/** True when the key event targets a text-entry control (shortcuts must not fire). */
export function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button', 'submit'].includes(type);
  }
  return false;
}

// Browser application handle given to the UI. main.ts implements it.

import type { Ctx } from './api';
import type { Game, NewGameOpts } from './game';
import type { SaveMeta } from './save';

export interface App {
  /** Context of the CURRENT game. The whole UI + renderer are rebuilt when a new game/load starts. */
  ctx: Ctx;
  game: Game;
  /** Index into SPEEDS (0 = paused). */
  getSpeed(): number;
  setSpeed(index: number): void;
  /** Tear everything down and start a new world. */
  newGame(opts: NewGameOpts): void;
  save(slot: string): Promise<void>;
  /** Tear down and load; resolves false if the slot is missing/corrupt. */
  load(slot: string): Promise<boolean>;
  listSaves(): Promise<SaveMeta[]>;
  deleteSave(slot: string): Promise<void>;
  /** Smoothed frames per second and simulation ticks per second actually achieved. */
  perf(): { fps: number; tps: number };
}

/** What src/ui/index.ts must export as `mountUI`. */
export interface UiHandle {
  /** Called every animation frame; the UI throttles its own refreshes. */
  update(dt: number): void;
  dispose(): void;
}

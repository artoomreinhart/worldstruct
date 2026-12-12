// Browser application handle given to the UI. main.ts implements it.

import type { Ctx } from './api';
import type { Game, NewGameOpts } from './game';
import type { SaveMeta } from './save';
import type { BattleTrial, TrialSettings } from './trial';

export interface VisitPlaceOpts {
  lat: number;
  lon: number;
  /**
   * Ground metres per tile. 1 or 2 builds the place block for block with Arnis (needs the local Arnis
   * bridge, see `placeEngine`); 4 and up uses the built-in map-tile builder.
   */
  metersPerTile: number;
  /** Map edge in tiles. */
  size: number;
  name?: string;
  /** Starting peoples (default 0: the place stands empty until you seed it). */
  tribes?: number;
  startEra?: number;
  sandbox?: boolean;
}

export interface PlaceHit {
  name: string;
  lat: number;
  lon: number;
}

export interface App {
  /** Context of the CURRENT game. The whole UI + renderer are rebuilt when a new game/load starts. */
  ctx: Ctx;
  game: Game;
  /** Index into SPEEDS (0 = paused). */
  getSpeed(): number;
  setSpeed(index: number): void;
  /**
   * Slow-motion override for watching a battle: the sim runs at this many ticks per second regardless
   * of the selected speed (use WATCH_TPS). null restores the normal speed.
   */
  setWatchSpeed(tps: number | null): void;
  getWatchSpeed(): number | null;
  /** A separate, rewindable fight. Only the browser app hosts a second viewport. */
  stageBattle?(settings: TrialSettings, container: HTMLElement): BattleTrial;
  /** Tear everything down and start a new world. */
  newGame(opts: NewGameOpts): void;
  save(slot: string): Promise<void>;
  /** Tear down and load; resolves false if the slot is missing/corrupt. */
  load(slot: string): Promise<boolean>;
  /**
   * Start a new history on a built-in map (core/maps.ts) such as the Earth. `width`/`height` are taken
   * from the map; `tribes` defaults to the map's suggestion. Rejects if the map cannot be read.
   */
  newGameOnMap(mapId: string, opts?: Partial<NewGameOpts>): Promise<void>;
  /**
   * Build a real place from open map data (OpenStreetMap buildings, roads, water and woods on open
   * elevation data) and start a game there. Needs the network. Rejects with a readable message.
   */
  visitPlace(opts: VisitPlaceOpts, onProgress?: (text: string) => void): Promise<void>;
  /** Look a place name or address up (OpenStreetMap Nominatim). Needs the network. */
  searchPlaces(query: string): Promise<PlaceHit[]>;
  /**
   * How real places can be built here: 'arnis' when the Arnis world generator can be run on this machine
   * (the game is served by `npm run dev` / `npm run preview`), otherwise 'tiles' (the built-in builder).
   */
  placeEngine(): Promise<'arnis' | 'tiles'>;
  /**
   * Open a Minecraft world that Arnis generated: the files of its folder (metadata.json and region/*.mca
   * are used). Rejects with a readable message if the folder is not an Arnis world.
   */
  importArnisWorld(files: File[], onProgress?: (text: string) => void): Promise<void>;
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

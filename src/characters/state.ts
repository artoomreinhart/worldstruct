// Module-private runtime context. Caches here are rebuilt on 'worldReady'; persistent data is in world.ext.characters.

import { DAYS_PER_MONTH } from '../core/constants';
import type { CharactersApi, Ctx } from '../core/api';
import type { Rng } from '../core/rng';
import type { Character, Id, Personality, Realm, World } from '../core/types';

/** Persistent module state kept in world.ext.characters (plain data). */
export interface CharState {
  /** Realm id -> ordered ruler history (id + name), for regnal numerals. */
  rulerHistory: Record<number, { id: number; name: string }[]>;
  /** Culture id -> dynasty ids of local noble houses used for generated nobles. */
  houses: Record<number, number[]>;
  /** Flat [id, dueTick, id, dueTick, ...] queue of dead characters awaiting a prune check. */
  deadQueue: number[];
  deadHead: number;
  /** Dead characters kept for now (living descendants) and re-checked each year. */
  recheck: number[];
  /** Realms whose council needs re-checking. */
  councilDirty: Record<number, true>;
  stats: { born: number; died: number; married: number; murders: number; pruned: number; coups: number };
}

export interface M {
  ctx: Ctx;
  world: World;
  rng: Rng;
  api: CharactersApi;
  living: Set<Id>;
  /** world.characters.size when caches were last in sync. */
  seenSize: number;
  courtCache: Map<Id, Character[]>;
  monthly: Set<Id>[];
  relationKeys: WeakMap<Character, number[]>;
  courtDirty: boolean;
  persCache: Map<Id, { sig: string; p: Personality }>;
  opCache: Map<number, number>;
  opTick: number;
  nbrCache: Map<Id, Id[]>;
  nbrYear: number;
}

export function newState(): CharState {
  return {
    rulerHistory: {},
    houses: {},
    deadQueue: [],
    deadHead: 0,
    recheck: [],
    councilDirty: {},
    stats: { born: 0, died: 0, married: 0, murders: 0, pruned: 0, coups: 0 },
  };
}

export function st(m: M): CharState {
  let s = m.world.ext.characters as CharState | undefined;
  if (!s) {
    s = newState();
    m.world.ext.characters = s;
  }
  if (!s.rulerHistory) s.rulerHistory = {};
  if (!s.houses) s.houses = {};
  if (!s.deadQueue) s.deadQueue = [];
  if (s.deadHead === undefined) s.deadHead = 0;
  if (!s.recheck) s.recheck = [];
  if (!s.councilDirty) s.councilDirty = {};
  if (!s.stats) s.stats = newState().stats;
  return s;
}

export function realmOf(m: M, id: Id | null | undefined): Realm | undefined {
  if (id === null || id === undefined) return undefined;
  const r = m.world.realms.get(id);
  return r && r.destroyedTick === null ? r : undefined;
}

export function invalidateCourts(m: M): void {
  m.courtDirty = true;
}

/** Keep the living-set in sync if somebody inserted characters directly into world.characters. */
export function syncLiving(m: M): void {
  if (m.world.characters.size === m.seenSize) return;
  rebuildLiving(m);
}

export function trackLiving(m: M, id: Id): void {
  m.living.add(id);
  m.monthly[id % DAYS_PER_MONTH].add(id);
  invalidateCourts(m);
}

export function untrackLiving(m: M, id: Id): void {
  m.living.delete(id);
  m.monthly[id % DAYS_PER_MONTH].delete(id);
  invalidateCourts(m);
}

export function rebuildLiving(m: M): void {
  m.living.clear();
  for (const due of m.monthly) due.clear();
  m.relationKeys = new WeakMap();
  for (const c of m.world.characters.values()) if (c.deathTick === null) trackLiving(m, c.id);
  m.seenSize = m.world.characters.size;
  m.courtDirty = true;
}

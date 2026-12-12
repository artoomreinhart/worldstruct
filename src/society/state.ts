// Shared state & small helpers for the society module. Module-private persistent data lives in
// world.ext.society (plain data); everything else here is a cache rebuilt on 'worldReady'.

import type { Ctx } from '../core/api';
import { Structure } from '../core/constants';
import { dominant } from '../core/util';
import type { Id, Realm, Settlement, World } from '../core/types';

export const N_STRUCT = Object.keys(Structure).length;
const CELL = 8;
const CELL_STRIDE = 4096;

/** Persistent society bookkeeping (world.ext.society). */
export interface SocExt {
  roadQueue: { a: Id; b: Id; level: number }[];
  /** "minId-maxId" -> road level already laid. */
  roadDone: Record<string, number>;
  lastGreatPlague: number;
  plagueLog: Record<string, number>;
}

/** Spatial hash of settlement centres. */
export class Spatial {
  private cells = new Map<number, Id[]>();
  count = 0;
  revision = 0;
  private key(x: number, y: number): number {
    return (y >> 3) * CELL_STRIDE + (x >> 3);
  }
  clear(): void {
    this.cells.clear();
    this.revision++;
    this.count = 0;
  }
  add(s: Settlement): void {
    const k = this.key(s.x, s.y);
    const l = this.cells.get(k);
    if (l) l.push(s.id);
    else this.cells.set(k, [s.id]);
    this.count++;
    this.revision++;
  }
  remove(s: Settlement): void {
    const l = this.cells.get(this.key(s.x, s.y));
    if (!l) return;
    const i = l.indexOf(s.id);
    if (i >= 0) {
      l.splice(i, 1);
      this.count--;
      this.revision++;
    }
  }
  /** Ids in cells overlapping the square [x-r, x+r] x [y-r, y+r] (may include some outside it). */
  near(x: number, y: number, r: number, out: Id[] = []): Id[] {
    const cx0 = Math.max(0, (x - r) >> 3);
    const cx1 = (x + r) >> 3;
    const cy0 = Math.max(0, (y - r) >> 3);
    const cy1 = (y + r) >> 3;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const l = this.cells.get(cy * CELL_STRIDE + cx);
        if (l) for (const id of l) out.push(id);
      }
    }
    return out;
  }
}

export class Soc {
  readonly world: World;
  readonly index = new Spatial();
  private pools = new WeakMap<Settlement, { revision: number; radius: number; neighbours: Settlement[] }>();
  /** Ids of world.units simulated by society. */
  readonly unitIds = new Set<Id>();
  constructor(readonly ctx: Ctx) {
    this.world = ctx.world;
  }

  get ext(): SocExt {
    const w = this.world;
    let e: SocExt | undefined = w.ext.society;
    if (!e) e = w.ext.society = { roadQueue: [], roadDone: {}, lastGreatPlague: -1e9, plagueLog: {} };
    e.roadQueue ??= [];
    e.roadDone ??= {};
    e.plagueLog ??= {};
    e.lastGreatPlague ??= -1e9;
    return e;
  }

  rebuild(): void {
    this.index.clear();
    for (const s of this.world.settlements.values()) this.index.add(s);
    this.unitIds.clear();
    for (const u of this.world.units.values()) if (u.ownerModule === 'society') this.unitIds.add(u.id);
  }

  /** Keep the spatial index honest if somebody changed world.settlements behind our back. */
  ensureIndex(): void {
    if (this.index.count !== this.world.settlements.size) this.rebuild();
  }

  realmOf(s: Settlement): Realm | undefined {
    const r = this.world.realms.get(s.realmId);
    return r && r.destroyedTick === null ? r : undefined;
  }

  /** Settlements whose centre is within `r` tiles (euclidean) of a tile. */
  nearSettlements(x: number, y: number, r: number): Settlement[] {
    this.ensureIndex();
    const out: Settlement[] = [];
    const r2 = r * r;
    for (const id of this.index.near(x, y, Math.ceil(r))) {
      const s = this.world.settlements.get(id);
      if (!s) continue;
      const dx = s.x - x;
      const dy = s.y - y;
      if (dx * dx + dy * dy <= r2) out.push(s);
    }
    return out;
  }

  /** Settlement centres are static. Reuse their food-pool neighbourhood until a town appears or
   * disappears. The entries are references, so food, occupation and population stay live. */
  foodPool(s: Settlement, radius: number): readonly Settlement[] {
    this.ensureIndex();
    const cached = this.pools.get(s);
    if (cached && cached.revision === this.index.revision && cached.radius === radius) return cached.neighbours;
    const neighbours = this.nearSettlements(s.x, s.y, radius);
    this.pools.set(s, { revision: this.index.revision, radius, neighbours });
    return neighbours;
  }

  /** True when no settlement centre is within Chebyshev distance < minDist. */
  clearOfSettlements(x: number, y: number, minDist: number): boolean {
    this.ensureIndex();
    for (const id of this.index.near(x, y, minDist)) {
      const s = this.world.settlements.get(id);
      if (!s) continue;
      if (Math.max(Math.abs(s.x - x), Math.abs(s.y - y)) < minDist) return false;
    }
    return true;
  }

  domCulture(s: Settlement): Id {
    return dominant(s.cultures);
  }
  domReligion(s: Settlement): Id {
    return dominant(s.religions);
  }
}

export const settlementKey = (a: Id, b: Id): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

/** Cheap deterministic per-tile noise in [0,1). */
export function jitter(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

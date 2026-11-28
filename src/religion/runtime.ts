// Shared runtime of the religion module: caches (rebuilt on worldReady), persistent module state in
// world.ext.religion, and the pure-ish rules (modifier / hostility / holy-war legality).

import type { Ctx, ModKey } from '../core/api';
import type { Id, Religion, ReligionKind, Settlement, World } from '../core/types';
import { dominant } from '../core/util';
import { computeEffects, tenetsConflict } from './data';

export interface RelState {
  /** Ids of 'missionary' / 'pilgrim' units owned by this module. */
  unitIds: Id[];
  /** years two faiths have shared settlements: "a-b" -> years. */
  coexist: Record<string, number>;
  /** Tick of the last schism founded. */
  lastSchismTick: number;
  /** Tick of the last year's yearly pass, so reload can't double-run. */
  version: number;
  /** Ticks of recent schisms / reformations (for the global per-decade cap). */
  schismLog?: number[];
  /** Kinds of faith that have ever existed (for "first of its kind" chronicle entries). */
  kindsSeen?: string[];
}

export interface SettlementRelExt {
  /** Fractional conversion pressure accumulated per faith id, applied once it exceeds 1%. */
  acc: Record<Id, number>;
  /** Recorded (announced) majority faith of the settlement: changes only past a margin and cooldown. */
  maj?: Id;
  /** Tick the recorded majority last changed. */
  majTick?: number;
}

/** Per-faith aggregates recomputed monthly from settlement shares. */
export interface FaithStats {
  followers: number;
  /** followers living in towns and cities (tier >= 2) */
  town: number;
  /** culture id -> follower weight */
  cultureW: Record<Id, number>;
  /** settlements where the faith has >= 25% share, biggest followers first */
  sites: Settlement[];
  realms: Set<Id>;
  /** followers living under a realm of another faith that does not tolerate them (weighted) */
  persecuted: number;
  /** follower-weighted prosperity sum */
  prosperity: number;
}

export const KIN_RANGE = 14; // tiles within which settlements count as neighbours

const KIND_GROUP: Record<ReligionKind, number> = {
  animism: 0, ancestor_worship: 0, pantheism: 0,
  polytheism: 1, henotheism: 1,
  monotheism: 2, dualism: 2,
  philosophy: 3, mystery_cult: 3,
};

export class Rt {
  readonly world: World;
  private mods = new Map<Id, Record<ModKey, number>>();
  private hostile = new Map<number, number>();
  private holy = new Map<number, boolean>();
  private neigh = new Map<Id, Id[]>();
  /** Cached ids of living faiths, refreshed with `invalidate`. */
  private living: Religion[] | null = null;
  stats = new Map<Id, FaithStats>();

  constructor(readonly ctx: Ctx) {
    this.world = ctx.world;
  }

  // ---- persistent state ----
  state(): RelState {
    const e = this.world.ext;
    let s = e.religion as RelState | undefined;
    if (!s) s = e.religion = { unitIds: [], coexist: {}, lastSchismTick: -99999, version: 1 };
    if (!s.unitIds) s.unitIds = [];
    if (!s.coexist) s.coexist = {};
    if (s.lastSchismTick === undefined) s.lastSchismTick = -99999;
    return s;
  }

  sext(s: Settlement): SettlementRelExt {
    let e = s.ext.religion as SettlementRelExt | undefined;
    if (!e) e = s.ext.religion = { acc: {} };
    if (!e.acc) e.acc = {};
    return e;
  }

  // ---- caches ----
  invalidate(): void {
    this.mods.clear();
    this.hostile.clear();
    this.holy.clear();
    this.living = null;
  }
  clearNeighbours(): void {
    this.neigh.clear();
  }
  rebuild(): void {
    this.invalidate();
    this.clearNeighbours();
  }

  rel(id: Id | undefined | null): Religion | undefined {
    return id === undefined || id === null ? undefined : this.world.religions.get(id);
  }

  livingFaiths(): Religion[] {
    if (!this.living) {
      const out: Religion[] = [];
      for (const r of this.world.religions.values()) if (r.extinctTick === null) out.push(r);
      this.living = out;
    }
    return this.living;
  }

  /** Settlements within KIN_RANGE tiles (cached; refreshed yearly). */
  neighbours(s: Settlement): Id[] {
    let n = this.neigh.get(s.id);
    if (!n) {
      n = [];
      const r2 = KIN_RANGE * KIN_RANGE;
      for (const o of this.world.settlements.values()) {
        if (o.id === s.id) continue;
        const dx = o.x - s.x;
        const dy = o.y - s.y;
        if (dx * dx + dy * dy <= r2) n.push(o.id);
      }
      this.neigh.set(s.id, n);
    }
    return n;
  }

  /** The settlement's recorded majority (stable under near-ties), falling back to the plain leader. */
  majorityOf(s: Settlement): Id {
    const m = (s.ext.religion as SettlementRelExt | undefined)?.maj;
    if (m !== undefined && (s.religions[m] ?? 0) > 0.02) return m;
    return dominant(s.religions);
  }

  // ---- rules ----
  modifier(religionId: Id, key: ModKey): number {
    let m = this.mods.get(religionId);
    if (!m) {
      const r = this.world.religions.get(religionId);
      if (!r) return 0;
      m = computeEffects(r);
      this.mods.set(religionId, m);
    }
    return m[key] ?? 0;
  }

  hasTenet(r: Religion, id: string): boolean {
    return r.tenets.includes(id);
  }

  /** 0..1 how doctrinally different two faiths are. */
  doctrinalDistance(a: Religion, b: Religion): number {
    const ga = KIND_GROUP[a.kind] ?? 0;
    const gb = KIND_GROUP[b.kind] ?? 0;
    const kd = a.kind === b.kind ? 0 : ga === gb ? 0.3 : Math.abs(ga - gb) === 1 ? 0.55 : 0.8;
    const union = new Set([...a.tenets, ...b.tenets]);
    let shared = 0;
    for (const t of a.tenets) if (b.tenets.includes(t)) shared++;
    const td = union.size ? 1 - shared / union.size : 0;
    const da = a.doctrines;
    const db = b.doctrines;
    let diff = 0;
    if (da.sacrifice !== db.sacrifice) diff++;
    if (da.afterlife !== db.afterlife) diff++;
    if (da.marriage !== db.marriage) diff++;
    if (da.clergy !== db.clergy) diff++;
    if (da.gender !== db.gender) diff++;
    if (da.holyWar !== db.holyWar) diff++;
    return Math.min(1, 0.35 * kd + 0.35 * td + 0.3 * (diff / 6));
  }

  /** parent/child/sibling heresy relationship. */
  isKin(a: Religion, b: Religion): boolean {
    if (a.parentId === b.id || b.parentId === a.id) return true;
    return a.parentId !== null && a.parentId === b.parentId;
  }

  rootOf(r: Religion): Id {
    return (r.ext?.lineage?.rootId as Id | undefined) ?? r.id;
  }

  hostility(aId: Id, bId: Id): number {
    if (aId === bId) return 0;
    const key = aId * 67108864 + bId;
    const c = this.hostile.get(key);
    if (c !== undefined) return c;
    const a = this.world.religions.get(aId);
    const b = this.world.religions.get(bId);
    let h: number;
    if (!a || !b) h = 0.3;
    else {
      const pl = a.doctrines.pluralism;
      const d = this.doctrinalDistance(a, b);
      if (this.isKin(a, b)) {
        h = 0.8 - 0.225 * pl;
      } else if (this.rootOf(a) === this.rootOf(b)) {
        h = Math.max(0.2, 0.7 - 0.225 * pl - 0.1 * (1 - d));
      } else {
        h = (0.18 + 0.8 * d) * (1.3 - 0.5 * pl);
      }
      if (b.doctrines.sacrifice === 'human' && a.doctrines.sacrifice !== 'human') h += 0.2;
      if (a.tenets.includes('syncretism')) h -= 0.15;
      if (a.tenets.includes('tolerance_of_strangers')) h -= 0.15;
      if (a.tenets.includes('purity_laws')) h += 0.08;
      if (a.tenets.includes('holy_warriors')) h += 0.05;
      h = Math.max(0, Math.min(1, h));
    }
    this.hostile.set(key, h);
    return h;
  }

  canHolyWar(aId: Id, bId: Id): boolean {
    if (aId === bId) return false;
    const key = aId * 67108864 + bId;
    const c = this.holy.get(key);
    if (c !== undefined) return c;
    const a = this.world.religions.get(aId);
    let ok = false;
    if (a && a.doctrines.holyWar && (a.organized || a.tenets.includes('warrior_cult') || a.tenets.includes('holy_warriors'))) {
      ok = this.hostility(aId, bId) >= 0.55;
    }
    this.holy.set(key, ok);
    return ok;
  }
}

export { tenetsConflict };

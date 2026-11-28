// Moving people: settlers (expansion), refugees (migration), caravans and ships (trade visuals).

import { advanceMover, findPath, inBounds, moverAt, type MoveMode } from '../core/grid';
import { clamp, dominant, mixShares, normalizeShares, years } from '../core/util';
import type { Id, Settlement, Unit, UnitKind } from '../core/types';
import { canFoundAt, destroySettlement, foundSettlement, updateTier } from './lifecycle';
import type { Soc } from './state';

export const MAX_SETTLERS = 40;
export const MAX_REFUGEES = 10;
export const MAX_CARAVANS = 40;
/** Minimum Chebyshev spacing for planned expansion sites (foundSettlement itself only needs 5). */
const SITE_SPACING = 6;
/** Minimum habitability of a planned site (marginal steppe / tundra / forest villages are fine). */
const SITE_HAB = 0.2;

interface SpawnOpts {
  kind: UnitKind;
  x: number;
  y: number;
  path: number[];
  realmId: Id | null;
  cultureId: Id | null;
  religionId: Id | null;
  count: number;
  from: Id | null;
  to: Id | null;
  target: number;
  variant?: number;
  ext?: Record<string, any>;
}

export function spawnUnit(S: Soc, o: SpawnOpts): Unit {
  const { world: w, ctx } = S;
  const u: Unit = {
    ...moverAt(o.x, o.y),
    id: ctx.newId(),
    kind: o.kind,
    ownerModule: 'society',
    realmId: o.realmId,
    cultureId: o.cultureId,
    religionId: o.religionId,
    count: o.count,
    fromSettlementId: o.from,
    toSettlementId: o.to,
    targetTile: o.target,
    variant: o.variant ?? 0,
    ext: { born: w.tick, ...(o.ext ?? {}) },
  };
  u.path = o.path;
  u.pathIndex = 0;
  w.units.set(u.id, u);
  S.unitIds.add(u.id);
  return u;
}

export function countUnits(S: Soc, kind: UnitKind): number {
  let n = 0;
  for (const id of S.unitIds) if (S.world.units.get(id)?.kind === kind) n++;
  return n;
}

function removeUnit(S: Soc, u: Unit): void {
  S.world.units.delete(u.id);
  S.unitIds.delete(u.id);
}

/** Remove people from a settlement without a death (they migrate). */
function takePeople(s: Settlement, n: number): void {
  s.pop -= n;
  s.food = Math.max(0, s.food - n * 2);
  const max = s.pop * 0.08;
  if (s.manpowerMax > max) s.manpowerMax = max;
  if (s.manpower > s.manpowerMax) s.manpower = s.manpowerMax;
}

function addPeople(S: Soc, dest: Settlement, count: number, cultures: Record<Id, number>, religions: Record<Id, number>): void {
  mixShares(dest.cultures, dest.pop, cultures, count);
  mixShares(dest.religions, dest.pop, religions, count);
  dest.pop += count;
  updateTier(S, dest);
}

function sharesOf(u: Unit, key: 'cultures' | 'religions'): Record<Id, number> {
  const e = u.ext[key] as Record<Id, number> | undefined;
  if (e && Object.keys(e).length) return e;
  const id = key === 'cultures' ? u.cultureId : u.religionId;
  return id === null ? {} : { [id]: 1 };
}

/** People with nowhere to go join the nearest settlement (any realm) or vanish. */
function joinNearest(S: Soc, u: Unit, x: number, y: number, preferRealm: Id | null): void {
  let best: Settlement | null = null;
  let bestD = Infinity;
  for (const s of S.nearSettlements(x, y, 40)) {
    const d = Math.hypot(s.x - x, s.y - y) - (preferRealm !== null && s.realmId === preferRealm ? 8 : 0);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (best) addPeople(S, best, u.count, sharesOf(u, 'cultures'), sharesOf(u, 'religions'));
  removeUnit(S, u);
}

function arriveSettler(S: Soc, u: Unit): void {
  const { world: w, ctx } = S;
  const realm = u.realmId !== null ? w.realms.get(u.realmId) : undefined;
  if (!realm || realm.destroyedTick !== null || u.cultureId === null || u.religionId === null) {
    joinNearest(S, u, u.x, u.y, u.realmId);
    return;
  }
  const tx = u.targetTile >= 0 ? u.targetTile % w.width : u.x;
  const ty = u.targetTile >= 0 ? (u.targetTile / w.width) | 0 : u.y;
  // original site, else nearest valid tile (spiral outwards)
  let site: [number, number] | null = null;
  const tries: [number, number, number][] = [];
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const x = tx + dx;
      const y = ty + dy;
      if (canFoundAt(S, x, y)) tries.push([x, y, dx * dx + dy * dy + ctx.rng.next()]);
    }
  }
  if (tries.length) {
    tries.sort((a, b) => a[2] - b[2]);
    site = [tries[0][0], tries[0][1]];
  }
  if (site) {
    const s = foundSettlement(S, {
      x: site[0],
      y: site[1],
      realmId: realm.id,
      cultureId: u.cultureId,
      religionId: u.religionId,
      pop: u.count,
    });
    if (s) {
      s.cultures = { ...sharesOf(u, 'cultures') };
      s.religions = { ...sharesOf(u, 'religions') };
      normalizeShares(s.cultures);
      normalizeShares(s.religions);
      s.wealth += u.count * 0.6;
      removeUnit(S, u);
      return;
    }
  }
  joinNearest(S, u, u.x, u.y, u.realmId);
}

function arriveRefugee(S: Soc, u: Unit): void {
  const dest = u.toSettlementId !== null ? S.world.settlements.get(u.toSettlementId) : undefined;
  if (dest) {
    addPeople(S, dest, u.count, sharesOf(u, 'cultures'), sharesOf(u, 'religions'));
    removeUnit(S, u);
  } else joinNearest(S, u, u.x, u.y, null);
}

export function stepUnits(S: Soc): void {
  const w = S.world;
  for (const id of S.unitIds) {
    const u = w.units.get(id);
    if (!u) {
      S.unitIds.delete(id);
      continue;
    }
    const mode = (u.ext.mode ?? 'land') as MoveMode;
    const done = advanceMover(w, u, u.kind === 'ship' ? 0.4 : 0.3, mode);
    if (!done) {
      if (w.tick - (u.ext.born ?? w.tick) > years(5)) {
        if (u.kind === 'settler' || u.kind === 'refugee') joinNearest(S, u, u.x, u.y, u.realmId);
        else removeUnit(S, u);
      }
      continue;
    }
    switch (u.kind) {
      case 'settler':
        arriveSettler(S, u);
        break;
      case 'refugee':
        arriveRefugee(S, u);
        break;
      case 'caravan':
      case 'ship': {
        const route = u.ext.route as number[] | undefined;
        if (!u.ext.back && route && route.length > 1 && u.fromSettlementId !== null && w.settlements.has(u.fromSettlementId)) {
          u.ext.back = true;
          const back = route.slice(0, -1).reverse();
          back.push(u.ext.startIdx as number);
          u.path = back;
          u.pathIndex = 0;
        } else removeUnit(S, u);
        break;
      }
      default:
        removeUnit(S, u);
    }
  }
}

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

function pendingTargets(S: Soc): number[] {
  const out: number[] = [];
  for (const id of S.unitIds) {
    const u = S.world.units.get(id);
    if (u && u.kind === 'settler' && u.targetTile >= 0) out.push(u.targetTile);
  }
  return out;
}

function findSite(S: Soc, s: Settlement, range: number, naval: boolean, pending: number[]): { x: number; y: number; far: boolean }[] {
  const { world: w, ctx } = S;
  const { rng, api } = ctx;
  const found: { x: number; y: number; sc: number; far: boolean }[] = [];
  const samples = naval ? 56 : 44;
  for (let n = 0; n < samples; n++) {
    // overseas parties (naval cultures) look farther afield on a share of their samples
    const far = naval && n >= 36;
    const ang = rng.range(0, Math.PI * 2);
    const d = far ? rng.range(10, range + 8) : rng.range(5, Math.min(range, naval ? 20 : range));
    const x = Math.round(s.x + Math.cos(ang) * d);
    const y = Math.round(s.y + Math.sin(ang) * d);
    if (!canFoundAt(S, x, y) || !S.clearOfSettlements(x, y, SITE_SPACING)) continue;
    let blocked = false;
    for (const p of pending) {
      if (Math.max(Math.abs((p % w.width) - x), Math.abs(((p / w.width) | 0) - y)) < SITE_SPACING) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const hab = api.worldgen.habitability(x, y);
    if (hab < SITE_HAB) continue;
    let owned = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (inBounds(w, x + dx, y + dy) && w.owner[(y + dy) * w.width + x + dx] !== -1) owned++;
      }
    }
    if (owned > 10) continue;
    // empty land attracts pioneers: nobody within 14 tiles of the site
    const lonely = S.nearSettlements(x, y, 14).length === 0;
    found.push({ x, y, far, sc: hab * 10 - d * (far ? 0.1 : 0.3) - owned * 0.25 + (lonely ? 3 : 0) + rng.next() });
  }
  found.sort((a, b) => b.sc - a.sc);
  return found.slice(0, 4);
}

export interface ExpandInfo {
  desire: number; // expansionDesire sum
  naval: number; // navalRange sum
}

/** Try to send out settlers. Returns true if a party left. */
export function tryExpand(S: Soc, s: Settlement, info: ExpandInfo): boolean {
  const { world: w, ctx } = S;
  const { rng } = ctx;
  if (w.tick < (s.ext.nextSettle ?? 0)) return false;
  if (s.pop < 100 || s.plague || s.ext.hunger > 0 || s.devastation > 30 || s.occupiedBy !== null || s.siegedBy !== null || s.unrest > 60) return false;
  const realm = S.realmOf(s);
  if (!realm) return false;
  if (countUnits(S, 'settler') >= Math.max(14, Math.min(MAX_SETTLERS, w.settlements.size >> 2))) return false;
  const delayNext = (yrs: number): void => {
    s.ext.nextSettle = w.tick + years(yrs);
  };
  const crowd = S.nearSettlements(s.x, s.y, 12).length - 1;
  if (crowd >= 12) return delayNext(2), false;
  const desire = clamp(1 + info.desire, 0.3, 3);
  let count = clamp(Math.round(s.pop * 0.22), 25, 140);
  if (s.pop - count < 55) count = s.pop - 55;
  if (count < 20) return false;
  const naval = info.naval > 0;
  const range = naval ? 30 : clamp(14 + 2 * s.tier, 14, 24);
  const sites = findSite(S, s, range, naval, pendingTargets(S));
  if (sites.length === 0) return delayNext(3), false;
  let path: number[] | null = null;
  let mode: MoveMode = 'land';
  let site = sites[0];
  for (let k = 0; k < Math.min(3, sites.length) && !path; k++) {
    site = sites[k];
    path = findPath(w, s.x, s.y, site.x, site.y, { mode: 'land', maxNodes: 5000 });
    if (!path && naval) {
      path = findPath(w, s.x, s.y, site.x, site.y, { mode: 'amphibious', maxNodes: 7000 });
      if (path) mode = 'amphibious';
    }
  }
  if (!path) return delayNext(2), false;
  const cultureId = dominant(s.cultures);
  const religionId = dominant(s.religions);
  takePeople(s, count);
  spawnUnit(S, {
    kind: 'settler',
    x: s.x,
    y: s.y,
    path,
    realmId: s.realmId,
    cultureId,
    religionId,
    count,
    from: s.id,
    to: null,
    target: site.y * w.width + site.x,
    ext: { cultures: { ...s.cultures }, religions: { ...s.religions }, mode },
  });
  delayNext(rng.range(22, 40) / desire);
  return true;
}

// ---------------------------------------------------------------------------
// Refugees & abandonment
// ---------------------------------------------------------------------------

export function trySendRefugees(S: Soc, s: Settlement): boolean {
  const { world: w, ctx } = S;
  const { api } = ctx;
  if ((s.ext.refugeeCd ?? 0) > w.tick || s.pop < 30) return false;
  if (countUnits(S, 'refugee') >= MAX_REFUGEES) return false;
  let best: Settlement | null = null;
  let bestSc = -Infinity;
  for (const o of S.nearSettlements(s.x, s.y, 25)) {
    if (o === s || o.unrest > 60 || o.devastation > 40 || o.ext.hunger > 0 || o.plague) continue;
    if (o.realmId !== s.realmId && api.military.areAtWar(s.realmId, o.realmId)) continue;
    const sc = -Math.hypot(o.x - s.x, o.y - s.y) - o.unrest * 0.1 - o.devastation * 0.1 + (o.realmId === s.realmId ? 6 : 0);
    if (sc > bestSc) {
      bestSc = sc;
      best = o;
    }
  }
  s.ext.refugeeCd = w.tick + 180;
  if (!best) return false;
  const path = findPath(w, s.x, s.y, best.x, best.y, { mode: 'land', maxNodes: 3500 });
  if (!path) return false;
  const count = clamp(Math.round(s.pop * 0.12), 5, 60);
  takePeople(s, count);
  spawnUnit(S, {
    kind: 'refugee',
    x: s.x,
    y: s.y,
    path,
    realmId: s.realmId,
    cultureId: dominant(s.cultures),
    religionId: dominant(s.religions),
    count,
    from: s.id,
    to: best.id,
    target: best.y * w.width + best.x,
    ext: { cultures: { ...s.cultures }, religions: { ...s.religions } },
  });
  return true;
}

export function abandon(S: Soc, s: Settlement): void {
  destroySettlement(S, s.id, 'abandoned');
}

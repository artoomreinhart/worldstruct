// Ambient wildlife: 'herd' and 'predator' Units owned by 'nature'.
//
// Species (Unit.variant), documented for the renderer:
// These match the renderer's model library:
//   herd:     0 deer, 1 sheep, 2 bison, 3 horses, 4 camels, 5 mammoths/elephants
//   predator: 0 wolves, 1 bear, 2 big cat

import type { Ctx } from '../core/api';
import { Biome, Structure } from '../core/constants';
import { advanceMover, findPath, hasPath, moverAt, setPath } from '../core/grid';
import type { Unit } from '../core/types';
import type { NatureRuntime } from './state';

export const HERD_SPECIES = ['deer', 'sheep', 'bison', 'horses', 'camels', 'mammoths'] as const;
export const PREDATOR_SPECIES = ['wolves', 'bear', 'big cat'] as const;

const ANIMAL_SPEED = 0.2;

export function wildlifeCap(landCount: number): number {
  return Math.min(50, Math.floor(landCount / 600));
}

/** Herd species for a biome, or -1 if herds do not live there. `roll` (0..1) picks between the biome's species. */
export function herdSpecies(biome: number, roll = 0): number {
  switch (biome) {
    case Biome.Forest:
    case Biome.Taiga:
    case Biome.Rainforest:
    case Biome.Swamp:
      return 0; // deer
    case Biome.Mountain:
      return 1; // sheep
    case Biome.Grassland:
      return roll < 0.6 ? 2 : 3; // bison / horses
    case Biome.Steppe:
      return roll < 0.55 ? 3 : 2; // horses / bison
    case Biome.Savanna:
      return roll < 0.65 ? 5 : 3; // elephants / horses
    case Biome.Desert:
      return 4; // camels
    case Biome.Tundra:
      return roll < 0.8 ? 5 : 0; // mammoths / deer
    default:
      return -1;
  }
}

/** Predator species for a biome (and temperature 0..255), or -1. `roll` (0..1) picks between candidates. */
export function predatorSpecies(biome: number, temp: number, roll = 0): number {
  switch (biome) {
    case Biome.Forest:
      return temp < 110 ? 0 : roll < 0.4 ? 1 : 0; // cold forests: wolves
    case Biome.Taiga:
      return roll < 0.55 ? 1 : 0; // bears / wolves
    case Biome.Mountain:
      return roll < 0.8 ? 1 : 0; // bears
    case Biome.Grassland:
    case Biome.Steppe:
    case Biome.Tundra:
      return 0; // wolves
    case Biome.Savanna:
    case Biome.Rainforest:
    case Biome.Swamp:
    case Biome.Desert:
      return 2; // big cats
    default:
      return -1;
  }
}

export function natureUnits(ctx: Ctx): Unit[] {
  const out: Unit[] = [];
  for (const u of ctx.world.units.values()) if (u.ownerModule === 'nature') out.push(u);
  return out;
}

function nearSettlement(ctx: Ctx, x: number, y: number, r: number): boolean {
  return !!ctx.api.society?.nearestSettlement?.(x, y, r);
}

function tileOk(ctx: Ctx, x: number, y: number, settleDist: number): boolean {
  const w = ctx.world;
  if (x < 0 || y < 0 || x >= w.width || y >= w.height_) return false;
  const i = y * w.width + x;
  const b = w.biome[i];
  if (b <= Biome.Lake || b === Biome.Ice || b === Biome.Wasteland) return false;
  if (w.owner[i] !== -1 || w.structure[i] !== Structure.None || w.fire[i] !== 0) return false;
  return !nearSettlement(ctx, x, y, settleDist);
}

export function spawnAnimal(ctx: Ctx, kind: 'herd' | 'predator'): Unit | null {
  const w = ctx.world;
  const rng = ctx.rng;
  for (let t = 0; t < 30; t++) {
    const x = rng.int(0, w.width - 1);
    const y = rng.int(0, w.height_ - 1);
    if (!tileOk(ctx, x, y, 9)) continue;
    const i = y * w.width + x;
    const roll = rng.next();
    const variant = kind === 'herd' ? herdSpecies(w.biome[i], roll) : predatorSpecies(w.biome[i], w.temperature[i], roll);
    if (variant < 0) continue;
    return createUnit(ctx, kind, x, y, variant, kind === 'herd' ? rng.int(6, 24) : rng.int(1, 3));
  }
  return null;
}

export function createUnit(ctx: Ctx, kind: 'herd' | 'predator', x: number, y: number, variant: number, count: number): Unit {
  const u: Unit = {
    id: ctx.newId(),
    kind,
    ownerModule: 'nature',
    realmId: null,
    cultureId: null,
    religionId: null,
    count,
    fromSettlementId: null,
    toSettlementId: null,
    targetTile: -1,
    variant,
    ext: { wait: ctx.rng.int(0, 40) },
    ...moverAt(x, y),
  };
  ctx.world.units.set(u.id, u);
  return u;
}

function chooseDestination(ctx: Ctx, u: Unit, herds: Unit[]): void {
  const w = ctx.world;
  const rng = ctx.rng;
  const here = u.y * w.width + u.x;
  const exposed = w.owner[here] !== -1 || nearSettlement(ctx, u.x, u.y, 4);
  for (let t = 0; t < 8; t++) {
    let tx: number;
    let ty: number;
    if (u.kind === 'predator' && herds.length && t < 4 && rng.next() < 0.6) {
      let best: Unit | null = null;
      let bd = 12;
      for (const h of herds) {
        const d = Math.hypot(h.x - u.x, h.y - u.y);
        if (d < bd && d > 1.5) {
          bd = d;
          best = h;
        }
      }
      if (!best) {
        tx = u.x + rng.int(-7, 7);
        ty = u.y + rng.int(-7, 7);
      } else {
        tx = best.x + rng.int(-1, 1);
        ty = best.y + rng.int(-1, 1);
      }
    } else {
      tx = u.x + rng.int(-8, 8);
      ty = u.y + rng.int(-8, 8);
    }
    if (Math.abs(tx - u.x) + Math.abs(ty - u.y) < 3) continue;
    if (!tileOk(ctx, tx, ty, exposed ? 9 : 5)) continue;
    if (u.kind === 'herd' && herdSpecies(w.biome[ty * w.width + tx]) < 0) continue;
    const path = findPath(w, u.x, u.y, tx, ty, { maxNodes: 350 });
    if (!path || path.length === 0 || path.length > 30) continue;
    setPath(u, path);
    u.targetTile = ty * w.width + tx;
    return;
  }
  u.ext.wait = rng.int(8, 25);
}

/** Cheap per-tick movement. */
export function stepWildlife(ctx: Ctx): void {
  const w = ctx.world;
  let herds: Unit[] | null = null;
  for (const u of w.units.values()) {
    if (u.ownerModule !== 'nature') continue;
    if (hasPath(u)) {
      advanceMover(w, u, ANIMAL_SPEED);
      continue;
    }
    const wait = (u.ext.wait as number) ?? 0;
    if (wait > 0) {
      u.ext.wait = wait - 1;
      continue;
    }
    if (!herds) herds = natureUnits(ctx).filter((h) => h.kind === 'herd');
    u.targetTile = -1;
    chooseDestination(ctx, u, herds);
    if (!hasPath(u)) continue;
    u.ext.wait = ctx.rng.int(10, 60); // rest after arriving
  }
}

/** Remove animals standing in water, hunted by fire, etc.; keep within the cap; predators eat herds. */
export function monthlyWildlife(ctx: Ctx, rt: NatureRuntime): void {
  const w = ctx.world;
  const rng = ctx.rng;
  const units = natureUnits(ctx);
  for (const u of units) {
    const i = u.y * w.width + u.x;
    if (w.biome[i] <= Biome.Lake) {
      w.units.delete(u.id);
      continue;
    }
    if (w.fire[i] !== 0 && u.kind === 'herd') {
      u.count = Math.floor(u.count / 2);
      if (u.count <= 0) w.units.delete(u.id);
    }
  }
  const live = natureUnits(ctx);
  const herds = live.filter((u) => u.kind === 'herd');
  for (const p of live) {
    if (p.kind !== 'predator') continue;
    for (const h of herds) {
      if (h.count > 0 && Math.abs(h.x - p.x) <= 2 && Math.abs(h.y - p.y) <= 2 && rng.next() < 0.4) {
        h.count -= rng.int(1, 3) * p.count;
        if (h.count <= 0) w.units.delete(h.id);
        break;
      }
    }
  }
  // top up toward the cap (about 4 herds per predator pack)
  const cap = wildlifeCap(rt.landCount);
  let total = natureUnits(ctx).length;
  if (total < cap && rng.next() < 0.5) {
    const hs = natureUnits(ctx).filter((u) => u.kind === 'herd').length;
    const ps = total - hs;
    if (spawnAnimal(ctx, ps * 4 < hs ? 'predator' : 'herd')) total++;
  }
}

export function yearlyWildlife(ctx: Ctx, rt: NatureRuntime): void {
  const w = ctx.world;
  const rng = ctx.rng;
  const cap = wildlifeCap(rt.landCount);
  let units = natureUnits(ctx);
  for (const u of units) {
    if (u.kind === 'herd') {
      if (rng.chance(0.07)) u.count -= rng.int(1, 4);
      else u.count = Math.min(40, Math.round(u.count * 1.15) + (u.count < 10 ? 1 : 0));
      if (u.count <= 0) {
        w.units.delete(u.id);
        continue;
      }
      if (u.count >= 28 && units.length < cap && rng.chance(0.5)) {
        const half = Math.floor(u.count / 2);
        u.count -= half;
        const child = createUnit(ctx, 'herd', u.x, u.y, u.variant, half);
        units.push(child);
      }
    } else if (u.kind === 'predator') {
      if (rng.chance(0.08)) {
        w.units.delete(u.id);
        continue;
      }
      if (u.count < 4 && rng.chance(0.25)) u.count++;
    }
  }
  units = natureUnits(ctx);
  // enforce the cap
  while (units.length > cap) {
    const k = rng.int(0, units.length - 1);
    w.units.delete(units[k].id);
    units.splice(k, 1);
  }
}

/** Initial population after generation (does nothing if wildlife already exists, e.g. after load). */
export function populateWildlife(ctx: Ctx, rt: NatureRuntime): void {
  const cap = wildlifeCap(rt.landCount);
  const have = natureUnits(ctx).length;
  const want = Math.floor(cap * 0.8);
  let tries = 0;
  for (let k = have; k < want && tries < want * 6; ) {
    tries++;
    const kind = k % 5 === 4 ? 'predator' : 'herd';
    if (spawnAnimal(ctx, kind)) k++;
  }
}

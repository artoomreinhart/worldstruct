// Structures: placing, removing, costs and the monthly build planner.

import { Biome, Resource, Structure } from '../core/constants';
import { DIRS8, inBounds, isCoastal, markDirtyIndex } from '../core/grid';
import { clamp } from '../core/util';
import type { Id, Settlement } from '../core/types';
import { modernity } from './eras';
import { jitter, type Soc } from './state';

export const HOUSE_CAP = [22, 45, 90, 185];

const BASE_COST: Record<number, number> = {
  [Structure.House]: 6,
  [Structure.Farm]: 5,
  [Structure.Pasture]: 6,
  [Structure.LumberCamp]: 8,
  [Structure.Mine]: 14,
  [Structure.Dock]: 16,
  [Structure.Market]: 30,
  [Structure.Workshop]: 28,
  [Structure.Granary]: 20,
  [Structure.Shrine]: 12,
  [Structure.Temple]: 45,
  [Structure.Palace]: 70,
  [Structure.Fort]: 40,
  [Structure.Barracks]: 30,
  [Structure.Library]: 45,
  [Structure.Monument]: 220,
  [Structure.Tomb]: 40,
  [Structure.Tower]: 25,
  [Structure.HolySite]: 50,
};

export const structureCost = (kind: number, level: number): number => (BASE_COST[kind] ?? 20) * (1 + 1.2 * level);

const MINE_RES = new Set<number>([
  Resource.Stone, Resource.Iron, Resource.Copper, Resource.Gold, Resource.Gems, Resource.Marble, Resource.Salt,
]);
export const isMineRes = (r: number): boolean => MINE_RES.has(r);

const isFreeTile = (S: Soc, i: number): boolean => {
  const w = S.world;
  const st = w.structure[i];
  return (st === Structure.None || st === Structure.Ruin) && w.biome[i] > Biome.Lake && w.biome[i] !== Biome.Ice;
};

const isUrbanKind = (st: number): boolean =>
  st === Structure.House || (st >= Structure.Market && st <= Structure.Tower && st !== Structure.Fort);

function neighbours(S: Soc, x: number, y: number, pred: (st: number) => boolean): number {
  const w = S.world;
  let n = 0;
  for (const [dx, dy] of DIRS8) {
    const nx = x + dx;
    const ny = y + dy;
    if (inBounds(w, nx, ny) && pred(w.structure[ny * w.width + nx])) n++;
  }
  return n;
}

/** Low score = better. null = unsuitable. */
function scoreTile(S: Soc, s: Settlement, kind: number, i: number, x: number, y: number, d: number): number | null {
  const w = S.world;
  const b = w.biome[i];
  const jit = jitter(x, y, s.id);
  const fert = w.fertility[i] / 255;
  const res = w.resource[i];
  switch (kind) {
    case Structure.House: {
      let sc = d + jit * 3 + fert * 1.4;
      if (b === Biome.Mountain) sc += 4;
      if (neighbours(S, x, y, (t) => t === Structure.House) > 0) sc -= 1.3;
      return sc;
    }
    case Structure.Farm: {
      if (d < 1.5) return null;
      const okBiome = b === Biome.Grassland || b === Biome.Savanna || b === Biome.Steppe;
      if (!okBiome && !(w.fertility[i] >= 100 && b !== Biome.Forest && b !== Biome.Mountain && b !== Biome.Swamp)) return null;
      if (w.fertility[i] < 60 || w.flora[i] >= 2) return null;
      let sc = -fert * 4 + d * 0.12 + jit * 0.8;
      if (neighbours(S, x, y, (t) => t === Structure.Farm) > 0) sc -= 0.9;
      if (res === Resource.Grain) sc -= 2;
      return sc;
    }
    case Structure.Pasture: {
      if (d < 2) return null;
      if (b !== Biome.Steppe && b !== Biome.Grassland && b !== Biome.Savanna) return null;
      return d * 0.1 + fert * 1.2 + jit - (res === Resource.Horses ? 4 : 0) - (b === Biome.Steppe ? 1 : 0);
    }
    case Structure.LumberCamp: {
      const forest = b === Biome.Forest || b === Biome.Taiga || b === Biome.Rainforest;
      if (!forest && w.flora[i] < 2) return null;
      if (w.flora[i] < 1) return null;
      return -w.flora[i] * 1.2 + d * 0.2 + jit;
    }
    case Structure.Mine:
      if (!isMineRes(res) || d < 0.5) return null;
      return d * 0.1 + jit;
    case Structure.Dock:
      if (!isCoastal(w, x, y) || b === Biome.Mountain) return null;
      return d + jit * 2;
    case Structure.Fort:
    case Structure.Tower: {
      if (d < 2) return null;
      return -d + jit * 1.5 - w.height[i] * 0.033 - (isCoastal(w, x, y) ? 0.5 : 0);
    }
    case Structure.Tomb:
      return Math.abs(d - 3) + jit * 2;
    case Structure.Palace:
      return d;
    case Structure.Temple:
    case Structure.Monument:
    case Structure.HolySite:
      return d * 0.7 + jit * 2.5 + (b === Biome.Mountain ? 3 : 0);
    default: {
      // other urban buildings
      let sc = d + jit * 2 + fert * 0.8;
      if (neighbours(S, x, y, isUrbanKind) > 0) sc -= 0.6;
      return sc;
    }
  }
}

export function setStructure(S: Soc, s: Settlement, i: number, kind: number, level: number): void {
  const w = S.world;
  const old = w.structure[i];
  if (old) s.buildings[old] = Math.max(0, s.buildings[old] - 1);
  w.structure[i] = kind;
  w.structureVariant[i] = kind ? clamp(level, 0, 3) : 0;
  if (kind) s.buildings[kind]++;
  markDirtyIndex(w, i);
}

/** Remove a structure from one of `s`'s tiles, optionally leaving a Ruin. */
export function clearStructure(S: Soc, s: Settlement, i: number, ruin: boolean): void {
  const w = S.world;
  const old = w.structure[i];
  if (old === Structure.None) return;
  if (old === Structure.Ruin && ruin) return;
  setStructure(S, s, i, ruin ? Structure.Ruin : Structure.None, 0);
}

export function findTile(S: Soc, s: Settlement, kind: number, replaceHouses = false): number {
  const w = S.world;
  let best = -1;
  let bestScore = Infinity;
  for (const i of s.tiles) {
    const free = isFreeTile(S, i);
    if (!free && !(replaceHouses && w.structure[i] === Structure.House)) continue;
    const x = i % w.width;
    const y = (i / w.width) | 0;
    const d = Math.hypot(x - s.x, y - s.y);
    const sc = scoreTile(S, s, kind, i, x, y, d);
    if (sc === null) continue;
    const total = free ? sc : sc + 0.5;
    if (total < bestScore) {
      bestScore = total;
      best = i;
    }
  }
  return best;
}

/** Outermost replaceable tile (used when force-building with no room). */
function findReplaceable(S: Soc, s: Settlement): number {
  const w = S.world;
  let best = -1;
  let bestD = -1;
  for (const i of s.tiles) {
    const st = w.structure[i];
    if (st !== Structure.House && st !== Structure.Farm && st !== Structure.Pasture && st !== Structure.LumberCamp) continue;
    const x = i % w.width;
    const y = (i / w.width) | 0;
    const d = Math.hypot(x - s.x, y - s.y);
    if (d < 1) continue;
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** The field closest to the settlement centre (the first to be built over), or -1. */
function nearestFarm(S: Soc, s: Settlement): number {
  const w = S.world;
  let best = -1;
  let bestD = Infinity;
  for (const i of s.tiles) {
    if (w.structure[i] !== Structure.Farm) continue;
    const d = Math.hypot((i % w.width) - s.x, ((i / w.width) | 0) - s.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return bestD > 1.5 ? best : -1;
}

function findOfKind(S: Soc, s: Settlement, kind: number): number {
  const w = S.world;
  for (const i of s.tiles) if (w.structure[i] === kind) return i;
  return -1;
}

/**
 * Place a structure on the best tile. Returns the tile index or -1. No wealth is charged here.
 * `force` demolishes an outlying house/field when the settlement has no free tile.
 */
export function buildStructure(S: Soc, s: Settlement, kind: number, level: number, force = false): number {
  if (kind <= Structure.None || kind >= s.buildings.length) return -1;
  const w = S.world;
  level = clamp(Math.round(level), 0, 3);
  if (kind === Structure.Palace || kind === Structure.HolySite) {
    const have = findOfKind(S, s, kind);
    if (have >= 0) {
      if (w.structureVariant[have] < level) {
        w.structureVariant[have] = level;
        markDirtyIndex(w, have);
      }
      return have;
    }
  }
  let i = findTile(S, s, kind, kind === Structure.Palace);
  if (i < 0 && force) {
    i = findReplaceable(S, s);
    if (i >= 0) clearStructure(S, s, i, false);
  }
  if (i < 0) return -1;
  setStructure(S, s, i, kind, level);
  return i;
}

/** Raise the level of one existing structure of `kind` (lowest level first). */
export function upgradeOne(S: Soc, s: Settlement, kind: number, maxLevel: number): boolean {
  const w = S.world;
  if (s.buildings[kind] <= 0) return false;
  // remember "everything of this kind is already at the cap" until the count or the cap changes
  const sig = maxLevel + 8 * s.buildings[kind];
  const done = (s.ext.upDone ??= {}) as Record<number, number>;
  if (done[kind] === sig) return false;
  let best = -1;
  let bestL = maxLevel;
  let bestD = Infinity;
  for (const i of s.tiles) {
    if (w.structure[i] !== kind) continue;
    const l = w.structureVariant[i];
    if (l >= maxLevel) continue;
    const d = Math.hypot((i % w.width) - s.x, ((i / w.width) | 0) - s.y);
    if (l < bestL || (l === bestL && d < bestD)) {
      bestL = l;
      bestD = d;
      best = i;
    }
  }
  if (best < 0) {
    done[kind] = sig;
    return false;
  }
  const cost = structureCost(kind, bestL + 1);
  if (s.wealth < cost) return false;
  s.wealth -= cost;
  w.structureVariant[best] = bestL + 1;
  markDirtyIndex(w, best);
  return true;
}

export interface PlanInfo {
  foodCap: number;
  housingCap: number;
  buildSpeed: number;
  era: number;
  ethos: string | undefined;
  organized: boolean;
  hasWar: boolean;
  isCapital: boolean;
  coastal: boolean;
}

/** Monthly construction planner: spends wealth on the most needed structures. Returns builds made. */
export function planBuilds(S: Soc, s: Settlement, info: PlanInfo): number {
  const { rng } = S.ctx;
  const pop = s.pop;
  const tier = s.tier;
  const b = s.buildings;
  const modern = modernity(info.era);
  let budget =
    1 + (tier >= 2 ? 1 : 0) + (rng.chance(clamp(info.buildSpeed, 0, 1)) ? 1 : 0) + (s.wealth > 400 ? 1 : 0) + (modern >= 2 ? 1 : 0);
  let made = 0;
  let stop = false;

  // later ages build denser: even a modest place raises tall housing
  const urbanPop = pop * (1 + 0.6 * modern);
  const houseLevel = clamp((urbanPop < 150 ? 0 : urbanPop < 600 ? 1 : urbanPop < 2000 ? 2 : 3) - (s.prosperity < 30 ? 1 : 0), 0, 3);
  // a crowded settlement with no room left rebuilds upward: huts become houses, townhouses, manors
  const crowdLevel = modern > 0 ? 3 : clamp(Math.max(houseLevel, tier + (info.era >= 2 ? 1 : 0)), 1, 3);
  const farmMax = clamp(Math.floor(info.era / 2) + (tier >= 2 ? 1 : 0) + (tier >= 3 ? 1 : 0), 0, 3);
  const utilLevel = clamp(tier - 1 + (info.era >= 3 ? 1 : 0) + (modern >= 2 ? 1 : 0), 0, 3);
  // factories and universities multiply with the machine ages; woodcutting and herding matter less
  const industrial = modern > 0 && tier >= 1 && pop >= 250;
  const workshopsWanted = Math.max(1, tier - 1) + (industrial ? Math.ceil(modern / 2) + (tier >= 3 ? 1 : 0) : 0);
  const librariesWanted =
    1 + (tier >= 4 ? 1 : 0) + (industrial && tier >= 3 ? 1 : 0) + (industrial && modern >= 3 && tier >= 2 ? 1 : 0);
  const rural = 1 + 0.6 * modern;

  const step = (kind: number, level: number): 'ok' | 'poor' | 'none' => {
    if (budget <= 0) return 'poor';
    const cost = structureCost(kind, level);
    if (s.wealth < cost) return 'poor';
    const t = buildStructure(S, s, kind, level);
    if (t < 0) return 'none';
    s.wealth -= cost;
    budget--;
    made++;
    return 'ok';
  };
  // Try to build `kind` when `have < want`. A shortage of wealth stops the whole plan (we save up).
  const want = (kind: number, count: number, level: number, saveUp = true): void => {
    if (stop || budget <= 0 || b[kind] >= count) return;
    const r = step(kind, level);
    if (r === 'poor' && saveUp) stop = true;
  };

  // 1. housing
  if (info.housingCap < pop * 1.05) {
    const r = step(Structure.House, houseLevel);
    if (r === 'none') {
      if (upgradeOne(S, s, Structure.House, crowdLevel)) {
        budget--;
        made++;
      } else if (info.foodCap > pop * 1.25 && tier >= 1 && s.wealth >= structureCost(Structure.House, houseLevel)) {
        // no room and nothing left to raise: a well-fed town builds over its inner fields (the hinterland feeds it)
        const f = nearestFarm(S, s);
        if (f >= 0) {
          clearStructure(S, s, f, false);
          setStructure(S, s, f, Structure.House, houseLevel);
          s.wealth -= structureCost(Structure.House, houseLevel);
          budget--;
          made++;
        }
      }
    } else if (r === 'poor') stop = true;
  }
  // 2. food
  if (!stop && info.foodCap < pop * 1.6) {
    let r = step(Structure.Farm, 0);
    if (r === 'none') {
      if (info.coastal && b[Structure.Dock] < 1 + tier) r = step(Structure.Dock, 0);
      if (r === 'none') r = step(Structure.Pasture, 0);
      if (r === 'none') {
        if (upgradeOne(S, s, Structure.Farm, farmMax + 1)) {
          budget--;
          made++;
        }
      }
    } else if (r === 'poor') stop = true;
  }
  // 2b. as yields climb, fewer fields feed more people: surplus farmland near the centre is built over
  if (!stop && modern > 0 && budget > 0 && info.foodCap > pop * 1.8 && b[Structure.Farm] > farmsKept(s, modern)) {
    const next =
      info.housingCap < pop * 1.3
        ? Structure.House
        : industrial && b[Structure.Workshop] < workshopsWanted
          ? Structure.Workshop
          : industrial && b[Structure.Library] < librariesWanted
            ? Structure.Library
            : Structure.None;
    if (next !== Structure.None) {
      const level = next === Structure.House ? houseLevel : utilLevel;
      const cost = structureCost(next, level);
      const f = s.wealth >= cost && rng.chance(0.2 + 0.06 * modern) ? nearestFarm(S, s) : -1;
      if (f >= 0) {
        setStructure(S, s, f, next, level);
        s.wealth -= cost;
        budget--;
        made++;
      }
    }
  }
  // 3. seat of power
  if (!stop && info.isCapital && b[Structure.Palace] < 1 && pop >= 60) want(Structure.Palace, 1, clamp(tier, 0, 3));
  // 4. the wishlist
  if (!stop) {
    const cultureLikesBooks = info.ethos === 'scholarly' || info.ethos === 'courtly';
    if (pop >= 120) want(Structure.Granary, 1 + (tier >= 3 ? 1 : 0), 0);
    if (pop >= 100) want(Structure.Shrine, 1, 0);
    if (info.coastal && pop >= 60) want(Structure.Dock, 1 + (tier >= 3 ? 1 : 0), 0);
    if (tier >= 2) want(Structure.Market, 1 + (tier >= 3 ? 1 : 0) + (tier >= 4 ? 1 : 0), utilLevel);
    if (pop >= 450 && b[Structure.Shrine] >= 1) want(Structure.Temple, 1 + (tier >= 3 ? 1 : 0), clamp(tier - 1 + (info.organized ? 1 : 0), 0, 3));
    if (pop >= 100 && info.era >= 1) {
      // mines on resource tiles
      const w = S.world;
      let mineable = 0;
      for (const i of s.tiles) if (isMineRes(w.resource[i]) && (info.era >= 1 || w.resource[i] === Resource.Stone)) mineable++;
      want(Structure.Mine, Math.min(mineable, 1 + Math.floor(pop / 250)), 0, false);
    }
    if (pop >= 80) want(Structure.LumberCamp, 1 + Math.floor(pop / (700 * rural)), 0, false);
    if (pop >= 80) want(Structure.Pasture, 1 + Math.floor(pop / (500 * rural)) + (info.ethos === 'nomadic' ? 2 : 0), 0, false);
    if (tier >= 2 || (info.era >= 1 && pop >= 300)) want(Structure.Workshop, workshopsWanted, utilLevel);
    if ((info.era >= 2 && tier >= 1 && pop >= 300) || (cultureLikesBooks && tier >= 2)) {
      want(Structure.Library, librariesWanted, utilLevel);
    }
    if (modern >= 2 && tier >= 3) want(Structure.Market, 3 + (tier >= 4 ? 1 : 0), utilLevel);
    if (info.hasWar && pop >= 150) want(Structure.Barracks, 1 + (tier >= 3 ? 1 : 0), utilLevel);
    // forts for border / war-torn / rich places
    const nearForeign = S.nearSettlements(s.x, s.y, 12).some((o) => o.realmId !== s.realmId);
    const fortWanted = (nearForeign || s.devastation > 25 || s.wealth > 500 || info.hasWar) && pop >= 250;
    if (fortWanted) want(Structure.Fort, 1 + (tier >= 3 ? 1 : 0), clamp(tier - 1, 0, 3), false);
    if (tier >= 2) want(Structure.Tower, Math.min(3, tier - 1), 0, false);
    // rare monument for rich cities
    if (tier >= 3 && b[Structure.Monument] < 1 && s.wealth > 600 && rng.chance(0.08)) {
      const cost = structureCost(Structure.Monument, 1);
      if (s.wealth >= cost && budget > 0) {
        const t = buildStructure(S, s, Structure.Monument, 1);
        if (t >= 0) {
          s.wealth -= cost;
          budget--;
          made++;
          S.ctx.chronicle({
            category: 'settlement',
            importance: 2,
            text: `A great monument is raised in ${s.name}.`,
            x: s.x,
            y: s.y,
            refs: [{ type: 'settlement', id: s.id }],
          });
        }
      }
    }
  }
  // 5. upgrades
  if (!stop) {
    // rebuilding goes faster in the machine ages
    for (let n = 0; n < (modern >= 2 ? 2 : 1); n++) {
      if (budget > 0 && s.wealth > structureCost(Structure.House, houseLevel) * 3 && upgradeOne(S, s, Structure.House, houseLevel)) {
        budget--;
        made++;
      }
    }
    if (budget > 0 && info.isCapital && upgradeOne(S, s, Structure.Palace, clamp(tier, 0, 3))) {
      budget--;
      made++;
    }
    for (const k of [Structure.Market, Structure.Workshop, Structure.Library, Structure.Fort, Structure.Barracks]) {
      if (budget <= 0) break;
      if (upgradeOne(S, s, k, k === Structure.Fort ? clamp(tier - 1, 0, 3) : utilLevel)) {
        budget--;
        made++;
      }
    }
    if (budget > 0 && upgradeOne(S, s, Structure.Temple, clamp(tier - 1 + (info.organized ? 1 : 0), 0, 3))) {
      budget--;
      made++;
    }
    if (budget > 0 && upgradeOne(S, s, Structure.Farm, farmMax)) {
      budget--;
      made++;
    }
  }
  return made;
}

/** Fields a settlement keeps however high yields climb: a share of its land that shrinks with each machine age. */
const farmsKept = (s: Settlement, modern: number): number => Math.max(2, Math.floor(s.tiles.length * (0.2 - 0.03 * modern)));

/** Highest-level Fort + 1 (0 if none). */
export function fortBase(S: Soc, s: Settlement): number {
  if (s.buildings[Structure.Fort] <= 0) return 0;
  const w = S.world;
  let best = -1;
  for (const i of s.tiles) if (w.structure[i] === Structure.Fort) best = Math.max(best, w.structureVariant[i]);
  return best + 1;
}

/** Initial buildings for a freshly founded settlement. */
export function seedStructures(S: Soc, s: Settlement): void {
  const houses = clamp(Math.ceil(s.pop / 22), 2, 8);
  for (let n = 0; n < houses; n++) buildStructure(S, s, Structure.House, 0);
  for (let n = 0; n < 2; n++) buildStructure(S, s, Structure.Farm, 0);
}

export type { Id };

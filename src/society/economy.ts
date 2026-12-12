// The monthly settlement simulation: food, growth, wealth, unrest, tiers, building, territory, links, expansion.

import type { ModKey } from '../core/api';
import { Biome, DAYS_PER_MONTH, Resource, Structure } from '../core/constants';
import { inBounds, isCoastal, markDirtyIndex } from '../core/grid';
import { clamp, dominant, modSum, pruneMods, seasonOf } from '../core/util';
import type { Settlement } from '../core/types';
import {
  cityPull, developmentEra, exportShare, foodEra, housingEra, levyShare, prosperityEra, taxEra, tradeEra,
} from './eras';
import { destroySettlement, updateTier } from './lifecycle';
import { plagueMonthly } from './plague';
import type { Soc } from './state';
import { clearStructure, fortBase, HOUSE_CAP, planBuilds } from './structures';
import { growTerritory, releaseTile } from './territory';
import { maybeCaravan, refreshLinks, tradeIncome } from './trade';
import { abandon, tryExpand, trySendRefugees } from './units';

/** Foraging potential (people fed per tile before fertility scaling) per biome. */
const BIOME_FOOD: number[] = [];
BIOME_FOOD[Biome.Ocean] = 0;
BIOME_FOOD[Biome.Coast] = 0;
BIOME_FOOD[Biome.Lake] = 0;
BIOME_FOOD[Biome.Beach] = 0.4;
BIOME_FOOD[Biome.Grassland] = 1.0;
BIOME_FOOD[Biome.Forest] = 0.5;
BIOME_FOOD[Biome.Rainforest] = 0.6;
BIOME_FOOD[Biome.Savanna] = 0.6;
BIOME_FOOD[Biome.Desert] = 0.08;
BIOME_FOOD[Biome.Steppe] = 0.5;
BIOME_FOOD[Biome.Taiga] = 0.3;
BIOME_FOOD[Biome.Tundra] = 0.15;
BIOME_FOOD[Biome.Ice] = 0;
BIOME_FOOD[Biome.Mountain] = 0.1;
BIOME_FOOD[Biome.Swamp] = 0.3;
BIOME_FOOD[Biome.Wasteland] = 0.05;

const SEASON_FOOD = [0.85, 1.1, 1.35, 0.6]; // spring, summer, autumn, winter

const RES_WEALTH: Record<number, number> = {
  [Resource.Gold]: 1.2,
  [Resource.Gems]: 1.0,
  [Resource.Spices]: 0.9,
  [Resource.Incense]: 0.6,
  [Resource.Wine]: 0.5,
  [Resource.Salt]: 0.5,
  [Resource.Furs]: 0.4,
  [Resource.Marble]: 0.3,
  [Resource.Iron]: 0.3,
  [Resource.Copper]: 0.3,
};

/** Radius within which neighbours share food. */
const POOL_RADIUS = 11;

/** How strongly a settlement draws on the neighbourhood food pool: cities pull harder than hamlets. */
const poolWeight = (s: Settlement): number => (s.ext.pw as number | undefined) ?? computeWeight(s);
const computeWeight = (s: Settlement, pull: number = s.ext.pull ?? cityPull(0)): number =>
  Math.pow(s.pop, pull) * (1 + 0.15 * s.tier) + 20;

const SLOW_KEYS: ModKey[] = [
  'popGrowth', 'foodYield', 'taxIncome', 'tradeIncome', 'buildSpeed', 'manpower', 'fortification', 'unrest', 'health',
  'expansionDesire', 'navalRange',
];

const alive = (S: Soc, s: Settlement): boolean => S.world.settlements.get(s.id) === s;

export function monthlySettlement(S: Soc, s: Settlement): void {
  const { world: w, ctx } = S;
  const { api, rng } = ctx;
  const tick = w.tick;
  const monthIdx = Math.floor(tick / DAYS_PER_MONTH);
  pruneMods(s.mods, tick);
  const realm = S.realmOf(s);
  const domC = dominant(s.cultures);
  const domR = dominant(s.religions);
  const culture = domC >= 0 ? w.cultures.get(domC) : undefined;
  const era = culture?.era ?? 0;

  // culture + faith modifiers change slowly: refresh them every quarter (or when the majorities change)
  let cm = s.ext.cm as { t: number; c: number; r: number; v: Partial<Record<ModKey, number>> } | undefined;
  if (!cm || cm.c !== domC || cm.r !== domR || tick - cm.t >= 90) {
    const v: Partial<Record<ModKey, number>> = {};
    for (const key of SLOW_KEYS) {
      v[key] = (domC >= 0 ? api.culture.modifier(domC, key) : 0) + (domR >= 0 ? api.religion.modifier(domR, key) : 0);
    }
    cm = s.ext.cm = { t: tick, c: domC, r: domR, v };
  }
  const slow = cm.v;
  const M = (key: ModKey): number => (slow[key] ?? 0) + (s.mods.length ? modSum(s.mods, key, tick) : 0) +
    (realm?.mods.length ? modSum(realm.mods, key, tick) : 0);

  // ---- tile scan: food, housing, resource wealth, flooding, ruins, lumbering ----
  let foodRaw = 0;
  const houseEra = housingEra(era);
  let housingCap = 25;
  let docks = 0;
  let resWealth = 0;
  let coastal = false;
  const flooded: number[] = [];
  const W = w.width;
  for (const i of s.tiles) {
    const b = w.biome[i];
    if (b <= Biome.Lake) {
      flooded.push(i);
      continue;
    }
    const st = w.structure[i];
    const lvl = w.structureVariant[i];
    const fert = w.fertility[i] / 255;
    const res = w.resource[i];
    const x = i % W;
    const y = (i / W) | 0;
    let f = BIOME_FOOD[b] * (0.4 + fert) * 2;
    if (res === Resource.Game) f += 2.5;
    else if (res === Resource.Grain) f += 3;
    switch (st) {
      case Structure.Farm:
        f = (14 + 18 * fert) * (1 + 0.4 * lvl) * (res === Resource.Grain ? 1.3 : 1) * (w.river[i] > 0 ? 1.15 : 1);
        break;
      case Structure.Pasture:
        f = 6 + 0.5 * f + (res === Resource.Horses ? 4 : 0);
        break;
      case Structure.House:
        housingCap += (HOUSE_CAP[lvl] ?? 20) * houseEra;
        f = 0;
        break;
      case Structure.Dock: {
        let fish = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (inBounds(w, x + dx, y + dy) && w.resource[(y + dy) * W + x + dx] === Resource.Fish) fish++;
          }
        }
        f = 8 + 3 * lvl + Math.min(10, fish * 1.5);
        docks++;
        break;
      }
      case Structure.LumberCamp:
        f *= 0.8;
        if (rng.chance(0.04)) {
          // clear a little forest nearby (worldgen's regrowth is the counterweight)
          const nx = x + rng.int(-1, 1);
          const ny = y + rng.int(-1, 1);
          if (inBounds(w, nx, ny)) {
            const ni = ny * W + nx;
            if (w.flora[ni] > 0) {
              w.flora[ni]--;
              markDirtyIndex(w, ni);
            }
          }
        }
        break;
      case Structure.Ruin:
        if (rng.chance(0.03)) clearStructure(S, s, i, false);
        break;
      case Structure.None:
        break;
      default:
        f *= 0.3;
    }
    foodRaw += f;
    const rw = RES_WEALTH[res];
    if (rw) resWealth += rw * (st === Structure.Mine ? 2.5 : 1);
    if (!coastal && isCoastal(w, x, y)) coastal = true;
  }
  if (flooded.length) {
    const centre = s.y * W + s.x;
    for (const i of flooded) {
      if (i === centre) {
        destroySettlement(S, s.id, 'drowned');
        return;
      }
      w.road[i] = 0;
      releaseTile(S, s, i);
    }
  }

  // ---- modifiers ----
  const mGrowth = M('popGrowth');
  const mFood = M('foodYield');
  const mTax = M('taxIncome');
  const mTrade = M('tradeIncome');
  const mBuild = M('buildSpeed');
  const mManpower = M('manpower');
  const mFort = M('fortification');
  const mUnrest = M('unrest');
  const mHealth = M('health');
  const mDesire = M('expansionDesire');
  const mNaval = M('navalRange');

  const markets = s.buildings[Structure.Market];
  const links = s.tradeLinks.length;

  // ---- food ----
  const eraMult = foodEra(era) + s.development / 350;
  const dmg = (1 - s.devastation / 150) * (s.occupiedBy !== null ? 0.75 : 1) * (s.plague ? 0.9 : 1);
  const foodOwn = foodRaw * eraMult * clamp(1 + mFood, 0.3, 2.5) * dmg;
  // regional pool: every settlement puts its exported share into the pool of its neighbourhood and draws
  // from the pools around it in proportion to its weight there, so towns live off their hinterland.
  const exported = exportShare(era);
  s.ext.pull = cityPull(era);
  const near = S.foodPool(s, POOL_RADIUS);
  const myWeight = computeWeight(s);
  s.ext.pw = myWeight;
  let att = 0;
  let imported = 0;
  for (const o of near) {
    const ow = poolWeight(o);
    att += ow;
    if (o === s) continue;
    if (o.occupiedBy !== null || o.devastation > 60) continue;
    const exp: number = o.ext.pExp ?? 0;
    if (exp <= 0) continue;
    if (o.realmId !== s.realmId && api.military.areAtWar(s.realmId, o.realmId)) continue;
    imported += (exp * myWeight) / Math.max(myWeight, (o.ext.pAtt as number | undefined) ?? ow);
  }
  // my own share of my own pool
  imported += (foodOwn * exported * myWeight) / Math.max(myWeight, att);
  s.ext.pAtt = att;
  s.ext.pExp = foodOwn * exported;
  const foodCap = foodOwn * (1 - exported) + imported;
  const production = foodCap * SEASON_FOOD[seasonOf(tick)];
  let net = production - s.pop;
  if (net < 0 && s.wealth > 5) {
    const cap = s.pop * 0.1 * (1 + Math.min(3, links) * 0.3) * (1 + (markets > 0 ? 0.5 : 0));
    const buy = Math.min(-net, cap, s.wealth / 0.15);
    s.wealth -= buy * 0.15;
    net += buy;
  }
  const storeMax = s.pop * (1.5 + s.buildings[Structure.Granary] * 1.5);
  s.food += net;
  let hunger = 0;
  if (s.food < 0) {
    hunger = clamp(-s.food / Math.max(1, s.pop), 0, 1);
    s.food = 0;
  }
  if (s.food > storeMax) s.food = storeMax;
  s.ext.hunger = hunger;

  // ---- population ----
  // seats of government and trading ports draw in people and provisions from far beyond their own fields
  const seat = realm && realm.capitalId === s.id ? 0.08 + 0.07 * (realm.rank || 0) : 0;
  const importBoost = 1 + 0.04 * Math.min(5, links) + 0.07 * Math.min(2, markets) + 0.07 * Math.min(3, docks) + seat;
  const K = Math.max(20, Math.min(foodCap * importBoost, (housingCap * 1.6 + 40) * (1 + seat)));
  const tiny = 1 + clamp((120 - s.pop) / 120, 0, 1) * 0.8;
  const r = 0.029 * clamp(1 + mGrowth + mHealth * 0.3, 0.2, 3) * tiny * (s.plague ? 0.5 : 1);
  const load = s.pop / K;
  let dP = (r / 12) * s.pop * (1 - load * load);
  if (dP < 0) dP = Math.max(dP, -s.pop * 0.02);
  dP -= s.pop * hunger * 0.06;
  let frac = (s.ext.popFrac ?? 0) + dP;
  const whole = Math.trunc(frac);
  frac -= whole;
  s.ext.popFrac = frac;
  if (s.pop + whole < 1) {
    s.pop = 0;
    destroySettlement(S, s.id, 'starvation');
    return;
  }
  s.pop += whole;
  updateTier(S, s);

  // ---- prosperity, tax, wealth ----
  const foodRatio = clamp(foodCap / Math.max(1, s.pop), 0, 3);
  const pTarget = clamp(
    25 +
      prosperityEra(era) +
      (foodRatio - 1) * 15 +
      s.development * 0.2 +
      Math.min(20, links * 3.5) +
      Math.min(12, s.wealth / 60) -
      s.devastation * 0.5 -
      hunger * 60 -
      (s.plague ? 10 : 0) -
      s.unrest * 0.15 +
      (realm ? (realm.stability - 50) * 0.1 : 0),
    0,
    100,
  );
  s.prosperity = clamp(s.prosperity + (pTarget - s.prosperity) * 0.15, 0, 100);
  s.taxIncome =
    s.pop * 0.01 * taxEra(era) * (0.5 + s.prosperity / 100) * clamp(1 + mTax, 0.2, 3) * (1 + 0.12 * Math.min(3, markets)) * (1 - s.unrest / 200) *
    (s.occupiedBy !== null ? 0.3 : 1);
  const tradeMult = clamp(1 + mTrade, 0.2, 3) * (1 + 0.2 * Math.min(2, markets));
  const gain = s.taxIncome * 1.4 + tradeIncome(S, s) * tradeMult * tradeEra(era) + resWealth * clamp(1 + mTrade * 0.5, 0.3, 2) + s.buildings[Structure.Workshop] * 0.8;
  s.wealth = clamp(s.wealth + gain, 0, 5000 + s.pop * 5);
  if (s.wealth > s.pop * 8) s.wealth -= (s.wealth - s.pop * 8) * 0.02; // idle riches leak away (feasts, theft, upkeep)

  // ---- unrest ----
  let t = 6;
  t += Math.min(40, hunger * 150);
  t += s.devastation * 0.25;
  if (s.occupiedBy !== null) t += 20;
  if (s.plague) t += 10 + s.plague.severity * 15;
  t += clamp((s.pop / housingCap - 1) * 30, 0, 15);
  if (realm) {
    for (const k in s.cultures) {
      if (+k === realm.cultureId) continue;
      t += s.cultures[k] * (1 - api.culture.acceptance(realm.cultureId, +k)) * 22;
    }
    const faithScale = 0.4 + (2 - clamp(realm.tolerance, 0, 2)) * 0.3;
    for (const k in s.religions) {
      if (+k === realm.religionId) continue;
      t += s.religions[k] * api.religion.hostility(realm.religionId, +k) * 25 * faithScale;
    }
    t -= (realm.stability - 50) * 0.12;
  }
  t += mUnrest;
  t -= Math.min(6, (s.garrison / Math.max(1, s.pop)) * 40);
  t -= s.prosperity * 0.1;
  const tTarget = clamp(t, 0, 100);
  s.unrest = clamp(s.unrest + clamp((tTarget - s.unrest) * 0.25, -6, 6), 0, 100);

  // ---- manpower, forts, garrison, development, devastation ----
  s.manpowerMax = s.pop * levyShare(era) * clamp(1 + mManpower, 0.3, 2);
  s.manpower = clamp(s.manpower + (s.manpowerMax - s.manpower) / 24, 0, s.manpowerMax);
  const fb = fortBase(S, s);
  s.fortLevel = fb > 0 ? clamp(Math.round(fb + mFort * 2), 0, 4) : 0;
  s.garrison = Math.round(
    (s.pop * 0.012 + s.buildings[Structure.Barracks] * 8 + s.buildings[Structure.Tower] * 2 + s.fortLevel * 6) * clamp(1 + mFort, 0.5, 2),
  );
  let kinds = 0;
  for (let k = 1; k < s.buildings.length; k++) if (s.buildings[k] > 0) kinds++;
  const devTarget = clamp(developmentEra(era) + Math.min(25, s.wealth / 40) + s.tier * 8 + kinds * 2, 0, 100);
  s.development = clamp(s.development + (devTarget - s.development) * 0.02, 0, 100);
  if (s.occupiedBy === null) s.devastation = Math.max(0, s.devastation - Math.max(0.15, s.devastation * 0.03));

  // ---- plague ----
  plagueMonthly(S, s, mHealth, era);
  if (!alive(S, s)) return;

  // ---- building & territory ----
  const isCapital = realm?.capitalId === s.id;
  planBuilds(S, s, {
    foodCap,
    housingCap,
    buildSpeed: mBuild,
    era,
    ethos: culture?.ethos,
    organized: domR >= 0 ? (w.religions.get(domR)?.organized ?? false) : false,
    hasWar: !!realm && realm.warIds.length > 0,
    isCapital,
    coastal,
  });
  growTerritory(S, s, 3 + s.tier * 1.5);

  // ---- links, caravans ----
  if ((monthIdx + s.id) % 6 === 0 || (s.tradeLinks.length === 0 && (monthIdx + s.id) % 2 === 0)) refreshLinks(S, s);
  maybeCaravan(S, s);

  // ---- migration ----
  if (s.pop < 10 && (hunger > 0 || s.devastation > 25 || s.plague || foodCap < s.pop * 1.1 || s.pop <= 3)) {
    abandon(S, s);
    return;
  }
  if (hunger > 0.2 || s.devastation > 50 || (s.ext.sackedTick !== undefined && tick - s.ext.sackedTick < 120 && s.devastation > 25)) {
    trySendRefugees(S, s);
    if (!alive(S, s)) return;
  }
  tryExpand(S, s, { desire: mDesire, naval: mNaval });
}


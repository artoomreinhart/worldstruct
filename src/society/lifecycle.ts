// Settlement lifecycle: founding, destruction, casualties, area damage, lookups, tiers.

import type { FoundSettlementOpts } from '../core/api';
import { Biome, Structure, TIER_NAMES } from '../core/constants';
import { forEachInRadius, inBounds, markDirtyIndex } from '../core/grid';
import { clamp, tierForPop, years } from '../core/util';
import type { Id, Settlement } from '../core/types';
import { N_STRUCT, type Soc } from './state';
import { clearStructure, seedStructures } from './structures';
import { claimInitial, claimTile } from './territory';

export const MIN_SETTLEMENT_DIST = 5;

/** Can a new settlement centre be placed on this tile? */
export function canFoundAt(S: Soc, x: number, y: number): boolean {
  const w = S.world;
  if (!inBounds(w, x, y)) return false;
  const i = y * w.width + x;
  if (w.biome[i] <= Biome.Lake || w.owner[i] !== -1) return false;
  return S.clearOfSettlements(x, y, MIN_SETTLEMENT_DIST);
}

function uniqueName(S: Soc, cultureId: Id): string {
  const { api, rng } = S.ctx;
  const taken = new Set<string>();
  for (const s of S.world.settlements.values()) taken.add(s.name);
  let name = '';
  for (let n = 0; n < 10; n++) {
    name = api.culture.name(cultureId, 'place') || 'Settlement';
    if (!taken.has(name)) return name;
  }
  const base = name || 'Settlement';
  const suffix = ['Upper', 'Lower', 'New', 'Old', 'Far', 'East', 'West', 'North', 'South'];
  for (let n = 0; n < 30; n++) {
    const cand = `${rng.pick(suffix)} ${base}`;
    if (!taken.has(cand)) return cand;
  }
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

export function foundSettlement(S: Soc, opts: FoundSettlementOpts): Settlement | null {
  const { world: w, ctx } = S;
  if (!canFoundAt(S, opts.x, opts.y)) return null;
  const realm = w.realms.get(opts.realmId);
  if (!realm) return null;
  const pop = Math.max(1, Math.round(opts.pop));
  const id = ctx.newId();
  const culture = w.cultures.get(opts.cultureId);
  const s: Settlement = {
    id,
    name: opts.name && opts.name.length ? opts.name : uniqueName(S, opts.cultureId),
    x: opts.x,
    y: opts.y,
    foundedTick: w.tick,
    realmId: opts.realmId,
    pop,
    tier: tierForPop(pop),
    cultures: { [opts.cultureId]: 1 },
    religions: { [opts.religionId]: 1 },
    food: pop * 3,
    wealth: 25 + pop * 0.4,
    taxIncome: 0,
    manpower: pop * 0.08,
    manpowerMax: pop * 0.08,
    prosperity: 45,
    unrest: 0,
    devastation: 0,
    development: 5 + (culture ? culture.era * 6 : 0),
    fortLevel: 0,
    garrison: Math.round(2 + pop * 0.01),
    tiles: [],
    buildings: new Array(N_STRUCT).fill(0),
    occupiedBy: null,
    siegedBy: null,
    plague: null,
    tradeLinks: [],
    isHolySiteOf: [],
    mods: [],
    ext: { popFrac: 0, hunger: 0, nextSettle: w.tick + years(ctx.rng.range(20, 35)) },
  };
  w.settlements.set(id, s);
  S.index.add(s);
  claimTile(S, s, opts.y * w.width + opts.x);
  claimInitial(S, s);
  seedStructures(S, s);
  if (!realm.settlementIds.includes(id)) realm.settlementIds.push(id);
  if (realm.capitalId === -1 || !w.settlements.has(realm.capitalId)) realm.capitalId = id;
  ctx.events.emit('settlementFounded', { settlementId: id });
  ctx.events.emit('effect', { kind: 'founding', x: s.x, y: s.y, radius: 3 });
  ctx.chronicle({
    category: 'settlement',
    importance: 1,
    text: realm.name ? `The ${realm.name} found the settlement of ${s.name}.` : `${s.name} is founded.`,
    x: s.x,
    y: s.y,
    refs: [
      { type: 'settlement', id },
      { type: 'realm', id: realm.id },
    ],
  });
  return s;
}

const DEATH_TEXT: Record<string, string> = {
  abandoned: 'is abandoned by its last inhabitants',
  drowned: 'is swallowed by the waves',
  plague: 'is emptied by plague',
  starvation: 'dies of hunger',
  famine: 'dies of hunger',
  war: 'is put to the torch',
  conquest: 'is put to the torch',
  sack: 'is put to the torch',
  fire: 'burns to the ground',
  disaster: 'is annihilated by disaster',
  divine: 'is struck down by divine wrath',
};

export function destroySettlement(S: Soc, id: Id, cause: string): void {
  const { world: w, ctx } = S;
  const s = w.settlements.get(id);
  if (!s) return;
  const { rng } = ctx;
  const realm = w.realms.get(s.realmId);
  // structures -> mostly gone, a few ruins; tiles freed
  for (const i of s.tiles) {
    const st = w.structure[i];
    if (st !== Structure.None && st !== Structure.Ruin) {
      w.structure[i] = rng.chance(0.25) ? Structure.Ruin : Structure.None;
      w.structureVariant[i] = 0;
    }
    if (w.owner[i] === id) w.owner[i] = -1;
    markDirtyIndex(w, i);
  }
  s.tiles = [];
  s.buildings.fill(0);
  if (realm) {
    const k = realm.settlementIds.indexOf(id);
    if (k >= 0) realm.settlementIds.splice(k, 1);
  }
  w.settlements.delete(id);
  S.index.remove(s);
  for (const oid of s.tradeLinks) {
    const o = w.settlements.get(oid);
    if (o) {
      const j = o.tradeLinks.indexOf(id);
      if (j >= 0) o.tradeLinks.splice(j, 1);
    }
  }
  s.tradeLinks = [];
  const done = S.ext.roadDone;
  for (const k of Object.keys(done)) {
    const [a, b] = k.split('-');
    if (+a === id || +b === id) delete done[k];
  }
  S.ext.roadQueue = S.ext.roadQueue.filter((j) => j.a !== id && j.b !== id);
  ctx.events.emit('settlementDestroyed', { settlementId: id, realmId: s.realmId, cause, x: s.x, y: s.y });
  if (s.tier >= 2) {
    ctx.chronicle({
      category: 'settlement',
      importance: 2,
      text: `The ${TIER_NAMES[s.tier].toLowerCase()} of ${s.name} ${DEATH_TEXT[cause] ?? 'falls to ruin'}.`,
      x: s.x,
      y: s.y,
      refs: [{ type: 'realm', id: s.realmId }],
    });
  }
}

/** Apply tier hysteresis, emit events. Call after pop changed. */
export function updateTier(S: Soc, s: Settlement): void {
  const nt = tierForPop(s.pop);
  let to = s.tier;
  if (nt > s.tier) to = nt;
  else if (nt < s.tier) {
    // hysteresis: only drop when clearly below the threshold of the current tier
    const thr = [0, 150, 800, 3000, 10000][s.tier];
    if (s.pop < thr * (s.tier >= 3 ? 0.88 : 0.93)) to = nt;
  }
  if (to === s.tier) return;
  const from = s.tier;
  s.tier = to;
  const { ctx } = S;
  ctx.events.emit('settlementTierChanged', { settlementId: s.id, from, to });
  if (to > from) {
    ctx.events.emit('effect', { kind: 'levelup', x: s.x, y: s.y, radius: 2 });
    // celebrate each milestone once per settlement, however often it wobbles around the threshold
    if (to >= 3 && to > ((s.ext.tierLogged as number | undefined) ?? 0)) {
      s.ext.tierLogged = to;
      ctx.chronicle({
        category: 'settlement',
        importance: to >= 4 ? 3 : 2,
        text: to >= 4 ? `${s.name} grows into a metropolis.` : `${s.name} grows into a city.`,
        x: s.x,
        y: s.y,
        refs: [{ type: 'settlement', id: s.id }],
      });
    }
  }
}

/** Remove `amount` people. Destroys the settlement when nobody is left. Returns deaths. */
export function applyPopLoss(S: Soc, id: Id, amount: number, cause: string): number {
  const s = S.world.settlements.get(id);
  if (!s || !(amount > 0)) return 0;
  const deaths = Math.min(s.pop, Math.round(amount));
  if (deaths <= 0) return 0;
  s.pop -= deaths;
  const max = s.pop * 0.08;
  if (s.manpowerMax > max) s.manpowerMax = max;
  if (s.manpower > s.manpowerMax) s.manpower = s.manpowerMax;
  if (s.pop <= 0) {
    s.pop = 0;
    destroySettlement(S, id, cause);
    return deaths;
  }
  updateTier(S, s);
  return deaths;
}

export function damageArea(S: Soc, x: number, y: number, radius: number, severity: number, cause: string): void {
  const { world: w, ctx } = S;
  severity = clamp(severity, 0, 1);
  if (severity <= 0) return;
  const hits = new Map<Id, number>();
  forEachInRadius(w, Math.round(x), Math.round(y), Math.max(0, radius), (_tx, _ty, i) => {
    const o = w.owner[i];
    if (o < 0) return;
    const s = w.settlements.get(o);
    if (!s) return;
    hits.set(o, (hits.get(o) ?? 0) + 1);
    const st = w.structure[i];
    if (st !== Structure.None && st !== Structure.Ruin && ctx.rng.chance(severity)) {
      clearStructure(S, s, i, ctx.rng.chance(0.45));
    }
    if (w.road[i] && severity > 0.6 && ctx.rng.chance(0.3)) w.road[i] = 0;
  });
  for (const [id, count] of hits) {
    const s = w.settlements.get(id);
    if (!s) continue;
    const share = count / Math.max(1, s.tiles.length);
    s.devastation = clamp(s.devastation + severity * share * 140 + severity * 12, 0, 100);
    s.ext.sackedTick = w.tick;
    applyPopLoss(S, id, s.pop * share * severity * 0.8, cause);
  }
}

export function settlementAt(S: Soc, x: number, y: number): Settlement | null {
  const w = S.world;
  if (!inBounds(w, x, y)) return null;
  const o = w.owner[y * w.width + x];
  return o >= 0 ? (w.settlements.get(o) ?? null) : null;
}

export function nearestSettlement(S: Soc, x: number, y: number, maxDist: number): Settlement | null {
  let best: Settlement | null = null;
  let bestD = maxDist * maxDist;
  for (const s of S.nearSettlements(x, y, maxDist)) {
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d <= bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}


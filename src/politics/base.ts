// Shared plumbing for the politics module: the per-game context object, defensive wrappers around the
// other modules' APIs (they may be stubs returning undefined) and small lookups.

import type { Ctx } from '../core/api';
import { DAYS_PER_MONTH } from '../core/constants';
import { dominant, isAlive, isRealmAlive, years } from '../core/util';
import type { Rng } from '../core/rng';
import type { Character, Id, Personality, Realm, War, World } from '../core/types';

export interface PCache {
  liveIds: Id[];
  liveSize: number;
  liveDirty: boolean;
  /** Realm id -> neighbouring realm ids (any realm owning a settlement within reach). */
  nbr: Map<Id, Id[]>;
  nbrTick: number;
  nbrDirty: boolean;
  /** Military strength per realm, valid for one month. */
  str: Map<Id, number>;
  strMonth: number;
}

export interface PCtx {
  ctx: Ctx;
  world: World;
  rng: Rng;
  cache: PCache;
}

export function makeCache(): PCache {
  return {
    liveIds: [],
    liveSize: -1,
    liveDirty: true,
    nbr: new Map(),
    nbrTick: -1e9,
    nbrDirty: true,
    str: new Map(),
    strMonth: -1,
  };
}

/** Tunables. */
export const TUNE = {
  /** Distance in tiles under which two settlements make their realms neighbours. */
  neighbourDist: 14,
  navalDist: 28,
  /** Rank thresholds: [settlements incl. vassals, population incl. vassals] for ranks 1..4. */
  rankSettlements: [3, 6, 12, 30],
  rankPop: [1500, 8000, 30000, 120000],
  /** A war is only started when the AI score reaches this. */
  warThreshold: 0.4,
  /** Monthly base chance multiplier applied to the war score. */
  warChance: 0.05,
  /** Disaffection (unrest + political causes) above which a settlement starts counting towards a revolt. */
  revolt: 58,
  revoltMonths: 4,
  /** Governing capacity: base settlements before ruler skill, centralisation and era. */
  capacityBase: 4,
  overextPerSettlement: 1.6,
  overextMax: 32,
  /** Minimum ticks between revolts in one settlement / one realm. */
  revoltSettlementCooldown: years(12),
  revoltRealmCooldown: years(6),
  maxClaims: 8,
  /** Monthly base chance of fabricating a claim. */
  claimBase: 0.006,
  /** Minimum gap between a realm's war declarations. */
  declareGap: years(1),
  /** Months of low stability before vassals drift away / the realm collapses. */
  driftMonths: 8,
  collapseMonths: 36,
  /** Factions radicalise beyond the plain mean discontent of their members. */
  factionBoost: 14,
  factionFire: 62,
  factionStrength: 1.1,
  /** Monthly base chance for a ripe faction to act. */
  factionMonthly: 0.06,
  populistUnrest: 40,
  revoltBase: 0.0001,
  /** Stability below which a realm counts towards collapse. */
  collapseStab: 20,
  /** Monthly chance of a domestic crisis in a calm realm. */
  crisisChance: 0.0007,
};

export function pstate(p: PCtx): { [k: string]: any } {
  const e = p.world.ext;
  if (!e.politics) e.politics = { v: 1 };
  return e.politics;
}

/** Machine ages a realm's culture has entered: 0 up to the Renaissance, 1 Industrial .. 5 Stellar. */
export const modernityOf = (p: PCtx, cultureId: Id): number => Math.max(0, (p.world.cultures.get(cultureId)?.era ?? 0) - 5);

export const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export const monthIndex = (tick: number): number => Math.floor(tick / DAYS_PER_MONTH);

export function realmOf(p: PCtx, id: Id | null | undefined): Realm | undefined {
  if (id === null || id === undefined) return undefined;
  const r = p.world.realms.get(id);
  return isRealmAlive(r) ? r : undefined;
}

export function charOf(p: PCtx, id: Id | null | undefined): Character | undefined {
  if (id === null || id === undefined) return undefined;
  const c = p.world.characters.get(id);
  return isAlive(c) ? c : undefined;
}

export function rulerOfRealm(p: PCtx, r: Realm): Character | undefined {
  return charOf(p, r.rulerId);
}

export function liveRealmIds(p: PCtx): Id[] {
  const c = p.cache;
  if (c.liveDirty || c.liveSize !== p.world.realms.size) {
    c.liveIds = [];
    for (const r of p.world.realms.values()) if (r.destroyedTick === null) c.liveIds.push(r.id);
    c.liveSize = p.world.realms.size;
    c.liveDirty = false;
  }
  return c.liveIds;
}

export function liveRealms(p: PCtx): Realm[] {
  const out: Realm[] = [];
  for (const id of liveRealmIds(p)) {
    const r = p.world.realms.get(id);
    if (isRealmAlive(r)) out.push(r);
  }
  return out;
}

export function ext(r: Realm): { [k: string]: any } {
  return r.ext;
}

/** Realm.ext defaults used by politics. Safe to call repeatedly. */
export function initExt(r: Realm, tick: number): void {
  const e = r.ext;
  if (e.enthroned === undefined) e.enthroned = tick;
  if (e.wins === undefined) e.wins = 0;
  if (e.losses === undefined) e.losses = 0;
  if (e.exhaust === undefined) e.exhaust = 0;
  if (e.restUntil === undefined) e.restUntil = 0;
  if (e.lastDeclared === undefined) e.lastDeclared = -1e9;
  if (e.lowStab === undefined) e.lowStab = 0;
  if (!e.grudge) e.grudge = {};
}

// ---- other modules, defensively -------------------------------------------------------------

export const ZERO_PERSONALITY: Personality = {
  boldness: 0,
  ambition: 0,
  greed: 0,
  honor: 0,
  compassion: 0,
  zeal: 0,
  rationality: 0,
  sociability: 0,
  vengefulness: 0,
};

export function personalityOf(p: PCtx, charId: Id | null | undefined): Personality {
  if (charId === null || charId === undefined) return ZERO_PERSONALITY;
  const v = p.ctx.api.characters.personality(charId);
  return v && typeof v === 'object' ? { ...ZERO_PERSONALITY, ...v } : ZERO_PERSONALITY;
}

export function cultureMod(p: PCtx, cultureId: Id, key: Parameters<Ctx['api']['culture']['modifier']>[1]): number {
  return num(p.ctx.api.culture.modifier(cultureId, key));
}

export function faithMod(p: PCtx, religionId: Id, key: Parameters<Ctx['api']['religion']['modifier']>[1]): number {
  return num(p.ctx.api.religion.modifier(religionId, key));
}

export function acceptance(p: PCtx, a: Id, b: Id): number {
  if (a === b) return 1;
  return num(p.ctx.api.culture.acceptance(a, b), a === b ? 1 : 0.5);
}

export function hostility(p: PCtx, a: Id, b: Id): number {
  if (a === b) return 0;
  return num(p.ctx.api.religion.hostility(a, b), 0);
}

/** Active wars the realm takes part in. Falls back to scanning world.wars if the API returns nothing. */
export function warsOf(p: PCtx, realmId: Id): War[] {
  const v = p.ctx.api.military.warsOf(realmId);
  if (Array.isArray(v)) return v;
  const out: War[] = [];
  for (const w of p.world.wars.values()) {
    if (w.endTick === null && (w.attackers.includes(realmId) || w.defenders.includes(realmId))) out.push(w);
  }
  return out;
}

export function atWar(p: PCtx, a: Id, b: Id): boolean {
  const v = p.ctx.api.military.areAtWar(a, b);
  if (typeof v === 'boolean') return v;
  for (const w of p.world.wars.values()) {
    if (w.endTick !== null) continue;
    if ((w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a)))
      return true;
  }
  return false;
}

/** Estimated population-based strength used when military.strength is unavailable. */
function fallbackStrength(p: PCtx, id: Id): number {
  let pop = 0;
  const r = p.world.realms.get(id);
  if (!r) return 0;
  const stack = [r];
  const seen = new Set<Id>();
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    for (const sid of x.settlementIds) pop += p.world.settlements.get(sid)?.pop ?? 0;
    for (const v of x.vassalIds) {
      const vr = realmOf(p, v);
      if (vr) stack.push(vr);
    }
  }
  return pop * 0.07;
}

/** Military strength of a realm (incl. vassals), cached per month. */
export function strengthOf(p: PCtx, id: Id): number {
  const c = p.cache;
  const m = monthIndex(p.world.tick);
  if (c.strMonth !== m) {
    c.str.clear();
    c.strMonth = m;
  }
  let v = c.str.get(id);
  if (v === undefined) {
    const raw = p.ctx.api.military.strength(id);
    v = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallbackStrength(p, id);
    c.str.set(id, v);
  }
  return v;
}

export function chron(
  p: PCtx,
  category: 'war' | 'politics' | 'character' | 'settlement',
  importance: 1 | 2 | 3,
  text: string,
  refs: { type: 'realm' | 'character' | 'settlement'; id: Id }[] = [],
  at?: { x: number; y: number },
): void {
  p.ctx.chronicle({ category, importance, text, refs, x: at?.x, y: at?.y });
}

export function capitalPos(p: PCtx, r: Realm): { x: number; y: number } | undefined {
  const s = p.world.settlements.get(r.capitalId);
  return s ? { x: s.x, y: s.y } : undefined;
}

export function domCulture(p: PCtx, shares: Record<Id, number>, fallback: Id): Id {
  const d = dominant(shares);
  return d >= 0 && p.world.cultures.has(d) ? d : fallback;
}

export function domFaith(p: PCtx, shares: Record<Id, number>, fallback: Id): Id {
  const d = dominant(shares);
  return d >= 0 && p.world.religions.has(d) ? d : fallback;
}

// Small pure helpers shared by all modules: time, shares, modifiers, realm/character lookups.

import { DAYS_PER_MONTH, DAYS_PER_YEAR, TIER_POP } from './constants';
import type { Battle, Character, Id, Modifier, Realm, Settlement, War, World } from './types';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

// ---- time ----
export const yearOf = (tick: number): number => Math.floor(tick / DAYS_PER_YEAR) + 1;
export const monthOf = (tick: number): number => Math.floor((tick % DAYS_PER_YEAR) / DAYS_PER_MONTH); // 0..11
export const dayOf = (tick: number): number => (tick % DAYS_PER_MONTH) + 1; // 1..30
/** 0 spring, 1 summer, 2 autumn, 3 winter. */
export const seasonOf = (tick: number): number => Math.floor(monthOf(tick) / 3);
/** Convert years to ticks. */
export const years = (n: number): number => Math.round(n * DAYS_PER_YEAR);
export const MONTH_NAMES = [
  'Thawmoon', 'Seedmoon', 'Bloommoon', 'Sunmoon', 'Highmoon', 'Goldmoon',
  'Harvestmoon', 'Leafmoon', 'Mistmoon', 'Frostmoon', 'Darkmoon', 'Icemoon',
] as const;
export function formatDate(tick: number): string {
  return `${dayOf(tick)} ${MONTH_NAMES[monthOf(tick)]}, Year ${yearOf(tick)}`;
}

// ---- characters ----
export const ageOf = (w: World, c: Character): number =>
  Math.floor(((c.deathTick ?? w.tick) - c.birthTick) / DAYS_PER_YEAR);
export const isAlive = (c: Character | undefined | null): c is Character => !!c && c.deathTick === null;

// ---- population shares (Settlement.cultures / .religions) ----
/** Id with the largest share, or -1 if empty. */
export function dominant(shares: Record<Id, number>): Id {
  let best = -1;
  let bestV = -1;
  for (const k in shares) {
    if (shares[k] > bestV) {
      bestV = shares[k];
      best = +k;
    }
  }
  return best;
}
export const shareOf = (shares: Record<Id, number>, id: Id): number => shares[id] ?? 0;
/** Rescale to sum 1 and drop slivers below 0.5%. */
export function normalizeShares(shares: Record<Id, number>): void {
  let total = 0;
  for (const k in shares) {
    if (shares[k] < 0.005) delete shares[k];
    else total += shares[k];
  }
  if (total <= 0) return;
  for (const k in shares) shares[k] /= total;
}
/** Move `fraction` of the whole population proportionally from all other ids to `toId`. */
export function shiftShares(shares: Record<Id, number>, toId: Id, fraction: number): void {
  const cur = shares[toId] ?? 0;
  const others = 1 - cur;
  if (others <= 0) return;
  const f = Math.min(fraction, others);
  const keep = (others - f) / others;
  for (const k in shares) if (+k !== toId) shares[k] *= keep;
  shares[toId] = cur + f;
  normalizeShares(shares);
}
/** Merge an incoming group (e.g. migrants) of `incomingPop` people into shares of a pop of `basePop`. */
export function mixShares(
  shares: Record<Id, number>,
  basePop: number,
  incoming: Record<Id, number>,
  incomingPop: number,
): void {
  const total = basePop + incomingPop;
  if (total <= 0) return;
  for (const k in shares) shares[k] = (shares[k] * basePop) / total;
  for (const k in incoming) shares[k] = (shares[k] ?? 0) + (incoming[k] * incomingPop) / total;
  normalizeShares(shares);
}

// ---- modifiers ----
/** Sum of a key over an entity's unexpired modifiers. */
export function modSum(mods: Modifier[], key: string, tick: number): number {
  if (!mods.length) return 0;
  let s = 0;
  for (const m of mods) if (m.untilTick > tick && m.effects[key]) s += m.effects[key];
  return s;
}
/** Add or refresh (same id replaces). */
export function addMod(mods: Modifier[], mod: Modifier): void {
  const i = mods.findIndex((m) => m.id === mod.id);
  if (i >= 0) mods[i] = mod;
  else mods.push(mod);
}
export function pruneMods(mods: Modifier[], tick: number): void {
  for (let i = mods.length - 1; i >= 0; i--) if (mods[i].untilTick <= tick) mods.splice(i, 1);
}
export const hasMod = (mods: Modifier[], id: string, tick: number): boolean =>
  mods.some((m) => m.id === id && m.untilTick > tick);

// ---- realms ----
export const isRealmAlive = (r: Realm | undefined | null): r is Realm => !!r && r.destroyedTick === null;
/** Follow liege links up to the independent realm at the top. */
export function topLiege(w: World, realmId: Id): Id {
  let id = realmId;
  for (let guard = 0; guard < 16; guard++) {
    const r = w.realms.get(id);
    if (!r || r.liegeId === null || r.liegeId === id) return id;
    id = r.liegeId;
  }
  return id;
}
/** The realm plus all direct and indirect vassals (living only). */
export function realmTree(w: World, realmId: Id): Realm[] {
  const out: Realm[] = [];
  const stack = [realmId];
  while (stack.length) {
    const r = w.realms.get(stack.pop()!);
    if (!r || r.destroyedTick !== null || out.includes(r)) continue;
    out.push(r);
    for (const v of r.vassalIds) stack.push(v);
  }
  return out;
}
/** All settlements held by a realm and (optionally) its vassal tree. */
export function realmSettlements(w: World, realmId: Id, includeVassals = true): Settlement[] {
  const out: Settlement[] = [];
  const realms = includeVassals ? realmTree(w, realmId) : [w.realms.get(realmId)].filter(isRealmAlive);
  for (const r of realms) {
    for (const sid of r.settlementIds) {
      const s = w.settlements.get(sid);
      if (s) out.push(s);
    }
  }
  return out;
}
export function realmPop(w: World, realmId: Id, includeVassals = true): number {
  let p = 0;
  for (const s of realmSettlements(w, realmId, includeVassals)) p += s.pop;
  return p;
}
export function activeWars(w: World): War[] {
  const out: War[] = [];
  for (const war of w.wars.values()) if (war.endTick === null) out.push(war);
  return out;
}

// ---- battles ----
/** The active (not yet ended) tactical battle whose field contains the tile, or null. */
export function battleAt(w: World, x: number, y: number): Battle | null {
  for (const b of w.battles.values()) {
    if (b.endTick !== null) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy <= b.radius * b.radius) return b;
  }
  return null;
}
/** The battle (active or just ended) an army is part of, or null. */
export function battleOfArmy(w: World, armyId: Id): Battle | null {
  for (const b of w.battles.values()) {
    if (b.sides[0].armyIds.includes(armyId) || b.sides[1].armyIds.includes(armyId)) return b;
  }
  return null;
}

// ---- settlements ----
export function tierForPop(pop: number): number {
  let t = 0;
  for (let i = 0; i < TIER_POP.length; i++) if (pop >= TIER_POP[i]) t = i;
  return t;
}

// ---- colours ----
/** h 0..360, s/l 0..1 -> 0xRRGGBB */
export function hsl(h: number, s: number, l: number): number {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return (Math.round((r + m) * 255) << 16) | (Math.round((g + m) * 255) << 8) | Math.round((b + m) * 255);
}
export const hexCss = (c: number): string => '#' + c.toString(16).padStart(6, '0');

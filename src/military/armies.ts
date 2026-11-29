// Army lifecycle: spawning, levies, disbanding, casualties.

import type { SpawnArmyOpts } from '../core/api';
import { dist, moverAt } from '../core/grid';
import type { Army, Id, Realm, Settlement, War } from '../core/types';
import { clamp, isAlive } from '../core/util';
import { activeWar, ax, num, ordinal, sideIn, type Mil } from './mil';
import { damageInBattle } from './tactical';
import { realmAge } from './tech';

export const LEVY_SHARE = 0.7;
export const MAX_ARMIES_PER_WAR = 3;
export const MAX_ARMIES_PER_REALM = 4;

export function realmBaseQuality(m: Mil, realm: Realm | undefined): number {
  if (!realm) return 1;
  const culture = m.world.cultures.get(realm.cultureId);
  const mod = num(m.ctx.api.culture.modifier(realm.cultureId, 'armyQuality'));
  // the pre-industrial eras refine the same weapons; later ages change the weapons themselves, which
  // battles, sieges and strength estimates weigh by tech age (see tech.ts) instead of through quality
  return 1 + mod + 0.08 * Math.min(5, culture?.era ?? 0);
}

function martialOf(m: Mil, leaderId: Id | null): number {
  if (leaderId === null) return 8;
  const c = m.world.characters.get(leaderId);
  return isAlive(c) ? c.skills.martial : 8;
}

/** Recompute quality from realm + leader. */
export function refreshQuality(m: Mil, a: Army): void {
  const e = ax(a);
  const realm = m.world.realms.get(a.realmId);
  e.baseQuality = realmBaseQuality(m, realm) * (a.isRebel ? 0.92 : 1);
  e.tech = realmAge(m.world, a.realmId);
  a.quality = clamp(e.baseQuality + (martialOf(m, a.leaderId) - 8) * 0.012, 0.5, 2.4);
}

export function setLeader(m: Mil, a: Army, leaderId: Id | null): void {
  if (a.leaderId !== null && a.leaderId !== leaderId) {
    const old = m.world.characters.get(a.leaderId);
    if (old && old.armyId === a.id) old.armyId = null;
  }
  a.leaderId = leaderId;
  if (leaderId !== null) {
    const c = m.world.characters.get(leaderId);
    if (c) c.armyId = a.id;
  }
  refreshQuality(m, a);
}

function pickLeader(m: Mil, realmId: Id): Id | null {
  const id = m.ctx.api.characters.pickCommander(realmId);
  if (typeof id !== 'number') return null;
  const c = m.world.characters.get(id);
  if (!isAlive(c)) return null;
  if (c.armyId !== null && m.world.armies.has(c.armyId)) return null;
  return id;
}

export function ensureLeader(m: Mil, a: Army): void {
  const id = pickLeader(m, a.realmId);
  if (id !== null) setLeader(m, a, id);
}

function armyName(m: Mil, realm: Realm | undefined, rebel: boolean): string {
  const base = realm?.name || 'the Realm';
  let n = 0;
  for (const a of m.world.armies.values()) if (a.realmId === realm?.id) n++;
  const pre = n > 0 ? `${ordinal(n + 1)} ` : '';
  if (rebel) return `${pre}${/rebel/i.test(base) ? base : base + ' Rebels'}`;
  return `${pre}Host of ${base}`;
}

export function spawnArmy(m: Mil, opts: SpawnArmyOpts): Army {
  const { world, ctx } = m;
  const realm = world.realms.get(opts.realmId);
  const id = ctx.newId();
  const soldiers = Math.max(1, Math.round(opts.soldiers));
  const rebel = !!opts.isRebel;
  const army: Army = {
    ...moverAt(opts.x, opts.y),
    id,
    realmId: opts.realmId,
    name: armyName(m, realm, rebel),
    soldiers,
    morale: 70,
    quality: 1,
    leaderId: null,
    state: 'idle',
    warId: opts.warId ?? null,
    targetSettlementId: null,
    siegeProgress: 0,
    homeSettlementId: opts.homeSettlementId ?? null,
    isRebel: rebel,
    embarked: false,
    ext: {},
  };
  const e = ax(army);
  e.born = world.tick;
  e.nextPlan = world.tick + (id % 5);
  if (army.homeSettlementId !== null) e.homes[army.homeSettlementId] = soldiers;
  if (army.warId === null) {
    for (const wid of realm?.warIds ?? []) {
      if (activeWar(world, wid)) {
        army.warId = wid;
        break;
      }
    }
  }
  world.armies.set(id, army);
  const leaderId = opts.leaderId !== undefined ? opts.leaderId : pickLeader(m, opts.realmId);
  setLeader(m, army, leaderId !== null && world.characters.has(leaderId) ? leaderId : null);
  const relMod = realm ? num(ctx.api.religion.modifier(realm.religionId, 'armyMorale')) : 0;
  const martial = martialOf(m, army.leaderId);
  e.baseMorale = clamp(70 + relMod * 100 + (martial - 8) * 0.8 + (rebel ? 8 : 0), 35, 100);
  army.morale = e.baseMorale;
  refreshQuality(m, army);
  return army;
}

/** Return `men` to the settlements recorded in homes, scaled to `total`. */
function returnMen(m: Mil, a: Army): void {
  const homes = ax(a).homes;
  let sum = 0;
  for (const k in homes) sum += homes[k];
  const scale = sum > 0 ? a.soldiers / sum : 0;
  let placed = 0;
  for (const k in homes) {
    const s = m.world.settlements.get(+k);
    if (!s) continue;
    const men = Math.round(homes[k] * scale);
    s.manpower = Math.max(s.manpower, Math.min(s.manpowerMax, s.manpower + men));
    placed += men;
  }
  if (placed < a.soldiers - 1 && a.homeSettlementId !== null) {
    const s = m.world.settlements.get(a.homeSettlementId);
    if (s) s.manpower = Math.max(s.manpower, Math.min(s.manpowerMax, s.manpower + (a.soldiers - placed)));
  }
}

export function removeArmy(m: Mil, a: Army): void {
  const world = m.world;
  if (a.leaderId !== null) {
    const c = world.characters.get(a.leaderId);
    if (c && c.armyId === a.id) c.armyId = null;
  }
  if (a.targetSettlementId !== null) {
    const s = world.settlements.get(a.targetSettlementId);
    if (s && s.siegedBy === a.id) s.siegedBy = null;
  }
  world.armies.delete(a.id);
}

export function disbandArmy(m: Mil, armyId: Id): void {
  const a = m.world.armies.get(armyId);
  if (!a) return;
  if (!a.isRebel || a.soldiers > 0) returnMen(m, a);
  removeArmy(m, a);
}

/** Make sure a destroyed rebel army ends its revolt. */
function rebelCheck(m: Mil, a: Army): void {
  const world = m.world;
  for (const o of world.armies.values()) if (o.realmId === a.realmId) return;
  const realm = world.realms.get(a.realmId);
  if (!realm || !realm.landless) return;
  for (const wid of realm.warIds) {
    const w = activeWar(world, wid);
    if (w && w.attackerId === realm.id) m.pendingEnds.push({ warId: w.id, result: 'defender' });
  }
}

export function destroyArmy(m: Mil, a: Army, cause: string): void {
  const { ctx } = m;
  if (a.leaderId !== null && cause === 'battle' && ctx.rng.chance(0.2)) {
    const lid = a.leaderId;
    removeArmy(m, a);
    ctx.api.characters.kill(lid, 'battle', null);
  } else {
    removeArmy(m, a);
  }
  if (a.isRebel) rebelCheck(m, a);
}

function attributeLosses(m: Mil, a: Army, deaths: number): void {
  const homes = ax(a).homes as Record<string, number>;
  const keys = Object.keys(homes);
  let tot = 0;
  for (const k of keys) tot += homes[k];
  if (tot <= 0) {
    if (a.homeSettlementId !== null && m.world.settlements.has(a.homeSettlementId)) {
      m.ctx.api.society.applyPopLoss(a.homeSettlementId, deaths, 'war');
    }
    return;
  }
  let remaining = deaths;
  for (let i = 0; i < keys.length && remaining > 0; i++) {
    const k = keys[i];
    const have = homes[k] ?? 0;
    let d = i === keys.length - 1 ? remaining : Math.round((deaths * have) / tot);
    d = Math.min(d, remaining, have);
    if (d <= 0) continue;
    homes[k] = have - d;
    remaining -= d;
    m.ctx.api.society.applyPopLoss(+k, d, 'war');
  }
}

/** `fromTactical` is set by the tactical battle sync, whose men are already gone from the regiments. */
export function damageArmy(m: Mil, armyId: Id, casualties: number, cause: string, fromTactical = false): number {
  const a = m.world.armies.get(armyId);
  if (!a) return 0;
  let deaths = Math.min(a.soldiers, Math.max(0, Math.round(casualties)));
  if (deaths <= 0) return 0;
  // an army in a tactical battle loses the men from its regiments (the hardest-hit lose morale)
  if (!fromTactical && a.state === 'fighting') deaths = damageInBattle(m, a, deaths) || deaths;
  a.soldiers -= deaths;
  const war = activeWar(m.world, a.warId);
  if (war) {
    const side = sideIn(war, a.realmId);
    if (side === 'attacker') war.attackerCasualties += deaths;
    else if (side === 'defender') war.defenderCasualties += deaths;
  }
  attributeLosses(m, a, deaths);
  if (a.soldiers <= 0) destroyArmy(m, a, cause);
  return deaths;
}

// ---- levies ----

export function realmArmies(m: Mil, realmId: Id): Army[] {
  const out: Army[] = [];
  for (const a of m.world.armies.values()) if (a.realmId === realmId) out.push(a);
  return out;
}

/** Levy up to `maxArmies` armies from a realm's own settlements. Returns number of armies raised. */
export function levyRealm(m: Mil, realm: Realm, war: War, maxArmies: number, share = LEVY_SHARE): number {
  const { world } = m;
  if (maxArmies <= 0) return 0;
  const owned: Settlement[] = [];
  let total = 0;
  for (const sid of realm.settlementIds) {
    const s = world.settlements.get(sid);
    if (!s || s.realmId !== realm.id) continue;
    // occupied by the enemy: cannot muster there
    if (s.occupiedBy !== null && sideIn(war, s.occupiedBy) !== sideIn(war, realm.id)) continue;
    owned.push(s);
    total += Math.max(0, s.manpower);
  }
  if (owned.length === 0 || total * share < 40) return 0;
  // muster points: capital first, then the biggest reservoirs
  owned.sort((p, q) => q.manpower - p.manpower);
  const k = clamp(Math.floor((total * share) / 220), 1, maxArmies);
  const musters: Settlement[] = [];
  const cap = owned.find((s) => s.id === realm.capitalId);
  if (cap && cap.manpower * share >= 10) musters.push(cap);
  for (const s of owned) {
    if (musters.length >= k) break;
    if (!musters.includes(s)) musters.push(s);
  }
  const groups = musters.map(() => ({ men: 0, homes: {} as Record<number, number> }));
  for (const s of owned) {
    const draw = Math.floor(s.manpower * share);
    if (draw <= 0) continue;
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i < musters.length; i++) {
      const d = musters[i] === s ? -1 : dist(s.x, s.y, musters[i].x, musters[i].y);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    s.manpower -= draw;
    groups[bi].men += draw;
    groups[bi].homes[s.id] = (groups[bi].homes[s.id] ?? 0) + draw;
  }
  let raised = 0;
  for (let i = 0; i < musters.length; i++) {
    const g = groups[i];
    const mu = musters[i];
    if (g.men < 25) {
      for (const k2 in g.homes) {
        const s = world.settlements.get(+k2);
        if (s) s.manpower += g.homes[k2];
      }
      continue;
    }
    const a = spawnArmy(m, {
      realmId: realm.id,
      x: mu.x,
      y: mu.y,
      soldiers: g.men,
      warId: war.id,
      homeSettlementId: mu.id,
    });
    ax(a).homes = g.homes;
    raised++;
  }
  return raised;
}

/** Periodic top-up for a belligerent realm. */
export function topUpLevy(m: Mil, realm: Realm, war: War): void {
  const mine = realmArmies(m, realm.id);
  if (mine.length >= MAX_ARMIES_PER_REALM) return;
  let forWar = 0;
  for (const a of mine) if (a.warId === war.id) forWar++;
  if (forWar >= MAX_ARMIES_PER_WAR) return;
  if (mine.length > 0 && realm.treasury < 0) return;
  if (forWar === 0) levyRealm(m, realm, war, 2);
  else levyRealm(m, realm, war, 1);
}

/** Disband the levies of a realm that has no active wars left. */
export function disbandIdleLevies(m: Mil, realmId: Id): void {
  const realm = m.world.realms.get(realmId);
  if (realm) {
    for (const wid of realm.warIds) if (activeWar(m.world, wid)) return;
  }
  for (const a of realmArmies(m, realmId)) disbandArmy(m, a.id);
}

export function armyCount(m: Mil): number {
  return m.world.armies.size;
}


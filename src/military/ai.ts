// Army AI: re-planned every ~5 days (staggered by army id). Daily work is just movement.

import { dist } from '../core/grid';
import type { Army, Settlement, War } from '../core/types';
import { clamp } from '../core/util';
import { hasPath, goToFriendly, nearestFriendly, pathTo, releaseSiege } from './move';
import { onArrive } from './siege';
import { agePower, realmAge } from './tech';
import {
  activeWar,
  armyPower,
  ax,
  controllerSide,
  nearbyArmies,
  otherSide,
  sideIn,
  sideRealms,
  warBetween,
  type Mil,
  type Side,
} from './mil';

function sidePowers(m: Mil, war: War): { att: number; def: number } {
  let att = 0;
  let def = 0;
  for (const a of m.world.armies.values()) {
    if (a.warId !== war.id) continue;
    const s = sideIn(war, a.realmId);
    if (s === 'attacker') att += armyPower(a);
    else if (s === 'defender') def += armyPower(a);
  }
  return { att, def };
}

export function planArmy(m: Mil, a: Army): void {
  const { world } = m;
  const t = world.tick;
  const e = ax(a);
  e.nextPlan = t + 5;
  e.tech = realmAge(world, a.realmId);
  const war = activeWar(world, a.warId);
  if (!war) return;
  const side = sideIn(war, a.realmId);
  if (!side) return;
  if (a.state === 'fighting') return;
  if (a.state === 'retreating' && hasPath(a)) return;
  const enemySide = otherSide(side);

  // ---- situational awareness ----
  const near = nearbyArmies(m, a.px, a.py, 9, m.tmp);
  const foes: Army[] = [];
  let E = 0;
  let F = armyPower(a);
  for (const b of near) {
    if (b === a) continue;
    if (warBetween(world, a, b)) {
      foes.push(b);
      if (dist(a.px, a.py, b.px, b.py) <= 7) E += armyPower(b);
    } else if (b.warId === a.warId && sideIn(war, b.realmId) === side && dist(a.px, a.py, b.px, b.py) <= 4) {
      F += armyPower(b) * 0.8;
    }
  }
  const realm = world.realms.get(a.realmId);
  // morale recovery while not fighting
  const cap = realm && realm.treasury < 0 ? e.baseMorale - 25 : e.baseMorale;
  if (a.morale < cap) a.morale = Math.min(cap, a.morale + (a.state === 'idle' ? 3 : 1));

  // ---- 1. flee / regroup ----
  if (!a.isRebel && (a.morale < 30 || (E > 0 && E > 2.2 * F))) {
    goToFriendly(m, a, war, side, 'regroup', 'retreating');
    return;
  }
  if (a.state === 'sieging') return;

  if (e.intent === 'regroup' && a.state === 'idle' && a.morale < 55 && !a.isRebel) return;
  const pw = sidePowers(m, war);
  const mine = side === 'attacker' ? pw.att : pw.def;
  const theirs = side === 'attacker' ? pw.def : pw.att;
  // ---- weak side holds at home as garrison ----
  if (!a.isRebel && theirs > 0 && mine < (side === 'defender' ? 0.45 : 0.3) * theirs && foes.length === 0) {
    if (a.state !== 'idle' || e.intent !== 'home') goToFriendly(m, a, war, side, 'home', 'marching');
    return;
  }

  // ---- 2. relieve a besieged friendly settlement ----
  let bestRelief: Army | null = null;
  let bd = 30;
  for (const rid of sideRealms(war, side)) {
    const r = world.realms.get(rid);
    if (!r) continue;
    for (const sid of r.settlementIds) {
      const s = world.settlements.get(sid);
      if (!s || s.siegedBy === null) continue;
      const b = world.armies.get(s.siegedBy);
      if (!b || !warBetween(world, a, b) || b.embarked) continue;
      let gp = armyPower(b);
      const grp = m.siegeGroups.get(sid);
      if (grp) {
        gp = 0;
        for (const g of grp) gp += armyPower(g);
      }
      if (gp > 1.3 * F) continue;
      const d = dist(a.px, a.py, b.px, b.py);
      if (d < bd) {
        bd = d;
        bestRelief = b;
      }
    }
  }
  if (bestRelief && chase(m, a, bestRelief, 'relieve')) return;

  // ---- 3. intercept a weaker enemy army nearby ----
  let target: Army | null = null;
  let td = 9;
  for (const b of foes) {
    if (b.embarked || b.state === 'retreating') continue;
    if (armyPower(b) > 0.75 * F) continue;
    const d = dist(a.px, a.py, b.px, b.py);
    if (d < td) {
      td = d;
      target = b;
    }
  }
  if (target && chase(m, a, target, 'chase')) return;

  // ---- 4. march on an enemy settlement ----
  marchOnSettlement(m, a, war, side, enemySide, F);
}

function chase(m: Mil, a: Army, b: Army, intent: string): boolean {
  const e = ax(a);
  const t = m.world.tick;
  if (e.intent === intent && e.chase === b.id && hasPath(a)) {
    const end = a.path[a.path.length - 1];
    const ex = end % m.world.width;
    const ey = (end / m.world.width) | 0;
    if (dist(ex, ey, b.px, b.py) <= 3 || t - e.chaseAt < 8) return true;
  }
  const r = pathTo(m, a, b.x, b.y, 1);
  if (r === 'defer') {
    e.nextPlan = t + 1;
    return true;
  }
  if (r === 'fail') return false;
  e.chaseAt = t;
  releaseSiege(m, a);
  e.intent = intent;
  e.chase = b.id;
  a.state = hasPath(a) ? 'marching' : 'idle';
  return true;
}

interface Cand {
  s: Settlement;
  score: number;
}

function marchOnSettlement(m: Mil, a: Army, war: War, side: Side, enemySide: Side, force: number): void {
  const { world } = m;
  const t = world.tick;
  const e = ax(a);
  const votes = new Map<number, number>();
  for (const o of m.list) {
    if (o === a || o.targetSettlementId === null || o.warId !== a.warId) continue;
    if (world.armies.get(o.id) !== o || sideIn(war, o.realmId) !== side) continue;
    votes.set(o.targetSettlementId, (votes.get(o.targetSettlementId) ?? 0) + 1);
  }
  const power = armyPower(a) + 1;
  const top: Cand[] = [];
  const targets = new Set(war.cb.targetSettlementIds);
  const raid = war.cb.kind === 'raid';
  for (const list of [sideRealms(war, enemySide), sideRealms(war, side)]) {
    for (const rid of list) {
      const r = world.realms.get(rid);
      if (!r || r.destroyedTick !== null) continue;
      for (const sid of r.settlementIds) {
        const s = world.settlements.get(sid);
        if (!s || controllerSide(war, s) !== enemySide) continue;
        if ((e.avoid[sid] ?? 0) > t) continue;
        const d = dist(a.px, a.py, s.x, s.y);
        let value = 1 + 0.3 * s.tier;
        if (r.capitalId === sid) value *= 2;
        if (targets.has(sid)) value *= a.isRebel ? 4 : 2.5;
        if (sideIn(war, s.realmId) === side) value *= 2.2; // liberation
        if (raid) value *= 1 + clamp(s.wealth / 300, 0, 2);
        const walls = (s.garrison + 15 + s.fortLevel * 25 + s.manpower * 0.1) * agePower(realmAge(world, s.occupiedBy ?? s.realmId));
        const resist = walls / power;
        let score = value / (1 + d / 12) / (1 + resist * 1.5);
        score *= 1 + 0.8 * Math.min(2, votes.get(sid) ?? 0);
        if (sid === a.targetSettlementId && e.intent === 'siege') score *= 1.4;
        if (top.length < 3 || score > top[top.length - 1].score) {
          top.push({ s, score });
          top.sort((p, q) => q.score - p.score);
          if (top.length > 3) top.pop();
        }
      }
    }
  }
  void force;
  const marchState = war.cb.kind === 'raid' ? 'raiding' : 'marching';
  for (const c of top) {
    const s = c.s;
    if (s.id === a.targetSettlementId && e.intent === 'siege' && hasPath(a)) {
      a.state = marchState;
      return;
    }
    const r = pathTo(m, a, s.x, s.y, 0);
    if (r === 'defer') {
      e.nextPlan = t + 1;
      return;
    }
    if (r === 'fail') {
      e.avoid[s.id] = t + 150;
      continue;
    }
    if (a.targetSettlementId !== s.id) releaseSiege(m, a);
    a.targetSettlementId = s.id;
    e.intent = 'siege';
    e.chase = -1;
    a.state = marchState;
    if (!hasPath(a)) onArrive(m, a);
    return;
  }
  // ---- 5. nothing to do: idle near home ----
  if (e.intent === 'home' && (a.state === 'idle' || hasPath(a))) return;
  if (nearestFriendly(m, a, war, side)) goToFriendly(m, a, war, side, 'home', 'marching');
}

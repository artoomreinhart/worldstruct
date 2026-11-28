// War score, force tallies and exhaustion.

import type { Id, Settlement, War } from '../core/types';
import { clamp } from '../core/util';
import { sideIn, wext, type Mil, type Side } from './mil';

export interface Force {
  armies: number;
  soldiers: number;
  manpower: number;
  casualties: number;
  broke: boolean;
}

export function sideForce(m: Mil, war: War, side: Side): Force {
  const world = m.world;
  const ids = side === 'attacker' ? war.attackers : war.defenders;
  const f: Force = {
    armies: 0,
    soldiers: 0,
    manpower: 0,
    casualties: side === 'attacker' ? war.attackerCasualties : war.defenderCasualties,
    broke: false,
  };
  for (const a of world.armies.values()) {
    if (ids.includes(a.realmId)) {
      f.armies++;
      f.soldiers += a.soldiers;
    }
  }
  for (const rid of ids) {
    const r = world.realms.get(rid);
    if (!r || r.destroyedTick !== null) continue;
    for (const sid of r.settlementIds) {
      const s = world.settlements.get(sid);
      if (s) f.manpower += s.manpower;
    }
  }
  f.broke = f.armies === 0 && f.manpower < 40;
  return f;
}

/** Settlements whose capture decides the war: cb targets, or the defender's capital. */
export function decisiveTargets(m: Mil, war: War): Settlement[] {
  const world = m.world;
  const out: Settlement[] = [];
  for (const sid of war.cb.targetSettlementIds) {
    const s = world.settlements.get(sid);
    if (s) out.push(s);
  }
  if (out.length === 0 && war.cb.kind !== 'raid') {
    const d = world.realms.get(war.defenderId);
    const cap = d ? world.settlements.get(d.capitalId) : undefined;
    if (cap) out.push(cap);
  }
  return out;
}

export function heldBy(war: War, s: Settlement, side: Side): boolean {
  return s.occupiedBy !== null && sideIn(war, s.occupiedBy) === side;
}

export function allTargetsHeld(m: Mil, war: War): boolean {
  const t = decisiveTargets(m, war);
  if (t.length === 0) return false;
  for (const s of t) if (!heldBy(war, s, 'attacker') && sideIn(war, s.realmId) !== 'attacker') return false;
  return true;
}

export function recomputeScore(m: Mil, war: War): number {
  const world = m.world;
  const ex = wext(world, war);
  const targets = new Set<Id>(war.cb.targetSettlementIds);
  const tally = (ids: Id[], by: Side): [number, number] => {
    let total = 0;
    let held = 0;
    for (const rid of ids) {
      const r = world.realms.get(rid);
      if (!r || r.destroyedTick !== null) continue;
      for (const sid of r.settlementIds) {
        const s = world.settlements.get(sid);
        if (!s) continue;
        let w = 1 + 0.3 * s.tier;
        if (r.capitalId === sid) w *= 2;
        if (targets.has(sid)) w *= 2.5;
        total += w;
        if (heldBy(war, s, by)) held += w;
      }
    }
    return [total, held];
  };
  const [wD, hD] = tally(war.defenders, 'attacker');
  const [wA, hA] = tally(war.attackers, 'defender');
  let occ = 95 * (wD > 0 ? hD / wD : 0) - 60 * (wA > 0 ? hA / wA : 0);
  if (allTargetsHeld(m, war)) occ = Math.max(occ, 60);
  const score = clamp(clamp(ex.battleScore, -70, 70) + occ + ex.drift, -100, 100);
  war.warScore = Math.round(score * 10) / 10;
  return war.warScore;
}

/** Exhaustion 0..100 of a side. */
export function exhaustion(m: Mil, war: War, side: Side): number {
  const f = sideForce(m, war, side);
  const pool = f.soldiers + f.manpower;
  let e = (100 * f.casualties) / (f.casualties + pool + 200);
  e += ((m.world.tick - war.startTick) / 30) * 0.5;
  const leader = m.world.realms.get(side === 'attacker' ? war.attackerId : war.defenderId);
  if (leader && leader.treasury < 0) e += 10;
  return clamp(e, 0, 100);
}

export function shiftBattleScore(m: Mil, war: War, winner: Side, weight: number): void {
  const ex = wext(m.world, war);
  ex.battleScore = clamp(ex.battleScore + (winner === 'attacker' ? weight : -weight), -70, 70);
  recomputeScore(m, war);
}


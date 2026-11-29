// Arrival handling, sieges, sacking, occupation and liberation.

import { dist, setPath } from '../core/grid';
import type { Army, Settlement, War } from '../core/types';
import { clamp, modSum } from '../core/util';
import { damageArmy } from './armies';
import {
  activeWar,
  adj,
  ax,
  controllerSide,
  leaderOf,
  nearbyArmies,
  num,
  otherSide,
  realmName,
  sideIn,
  state,
  warBetween,
  type Mil,
  type Side,
} from './mil';
import { goToFriendly, releaseSiege } from './move';
import { recomputeScore } from './score';
import { setAssaultHook, startAssault } from './tactical';
import { agePower, realmAge, wallsAgainst } from './tech';

export const SIEGE_MAX_RATE = 9;

/** Called when an army finishes its path. */
export function onArrive(m: Mil, a: Army): void {
  const e = ax(a);
  const t = m.world.tick;
  const war = activeWar(m.world, a.warId);
  const side = war ? sideIn(war, a.realmId) : null;
  if (!war || !side) {
    a.state = 'idle';
    return;
  }
  if (a.state === 'retreating' || e.intent === 'home' || e.intent === 'regroup') {
    a.state = 'idle';
    e.intent = 'none';
    return;
  }
  if (e.intent === 'siege' && a.targetSettlementId !== null) {
    beginSiege(m, a, war, side);
    return;
  }
  a.state = 'idle';
  e.intent = 'none';
  e.nextPlan = t;
}

export function beginSiege(m: Mil, a: Army, war: War, side: Side): void {
  const { world } = m;
  const e = ax(a);
  const t = world.tick;
  const s = a.targetSettlementId !== null ? world.settlements.get(a.targetSettlementId) : undefined;
  if (!s || controllerSide(war, s) !== otherSide(side)) {
    releaseSiege(m, a);
    a.state = 'idle';
    e.intent = 'none';
    e.nextPlan = t;
    return;
  }
  if (dist(a.px, a.py, s.x, s.y) > 2.5) {
    a.state = 'idle';
    e.nextPlan = t;
    return;
  }
  if (s.occupiedBy !== null && sideIn(war, s.realmId) === side) {
    // Liberation: our own (or allied) town held by the enemy.
    const near = nearbyArmies(m, s.x, s.y, 2.5, m.tmp);
    for (const b of near) {
      if (b !== a && warBetween(world, a, b)) {
        a.state = 'idle';
        e.nextPlan = t + 1;
        return;
      }
    }
    liberate(m, s, war, a);
    return;
  }
  const lead = s.siegedBy !== null ? world.armies.get(s.siegedBy) : undefined;
  if (!lead || lead === a || lead.state !== 'sieging' || sideIn(war, lead.realmId) !== side) s.siegedBy = a.id;
  a.state = 'sieging';
  setPath(a, []);
}

export function liberate(m: Mil, s: Settlement, war: War, a: Army): void {
  const { world, ctx } = m;
  s.occupiedBy = null;
  s.siegedBy = null;
  delete state(world).occ[s.id];
  a.state = 'idle';
  releaseSiege(m, a);
  ax(a).intent = 'none';
  ax(a).nextPlan = world.tick;
  a.morale = clamp(a.morale + 5, 0, 100);
  recomputeScore(m, war);
  ctx.chronicle({
    category: 'war',
    importance: 1,
    text: `${s.name} is liberated by ${adj(realmName(world, a.realmId))} forces.`,
    x: s.x,
    y: s.y,
    refs: [{ type: 'settlement', id: s.id }],
  });
}

/** Per-day siege progress for every settlement under siege (groups gathered by the daily loop). */
export function siegeTick(m: Mil): void {
  const { world } = m;
  const t = world.tick;
  for (const [sid, group] of m.siegeGroups) {
    const s = world.settlements.get(sid);
    const live = group.filter((a) => world.armies.get(a.id) === a && a.state === 'sieging');
    if (live.length === 0) continue;
    const war = activeWar(world, live[0].warId);
    const side = war ? sideIn(war, live[0].realmId) : null;
    if (!s || !war || !side || controllerSide(war, s) !== otherSide(side)) {
      for (const a of live) {
        releaseSiege(m, a);
        a.state = 'idle';
        ax(a).nextPlan = t;
      }
      continue;
    }
    let lead = s.siegedBy !== null ? world.armies.get(s.siegedBy) : undefined;
    if (!lead || !live.includes(lead)) {
      lead = live[0];
      s.siegedBy = lead.id;
    }
    let offense = 0;
    let attAge = 0;
    for (const a of live) {
      const age = realmAge(world, a.realmId);
      attAge = Math.max(attAge, age);
      offense += a.soldiers * a.quality * agePower(age) * (0.6 + a.morale / 250);
    }
    const occ = state(world).occ[s.id];
    const defAge = realmAge(world, s.occupiedBy ?? s.realmId);
    const defense = (s.garrison + 15 + s.manpower * 0.15 + (occ ? occ.garrison : 0)) * agePower(defAge);
    const owner = world.realms.get(s.realmId);
    const fortMod = (owner ? num(m.ctx.api.culture.modifier(owner.cultureId, 'fortification')) : 0) + modSum(s.mods, 'fortification', t);
    // walls raised against an older age's weapons crumble under a newer one's
    const fortFactor = 1 + 0.9 * wallsAgainst(s.fortLevel, attAge, defAge) * Math.max(0.2, 1 + fortMod);
    const ratio = offense / defense;
    const rate = clamp(1.4 * (ratio - 0.8), 0, SIEGE_MAX_RATE) / fortFactor;
    const le = ax(lead);
    if (rate <= 0) le.stuck++;
    else le.stuck = 0;
    const progress = Math.min(100, lead.siegeProgress + rate);
    for (const a of live) a.siegeProgress = progress;
    // attrition and morale
    for (const a of live) {
      const ea = ax(a);
      ea.attr += a.soldiers * 0.0004 * (1 + s.fortLevel * 0.5);
      if (ea.attr >= 1) {
        const k = Math.floor(ea.attr);
        ea.attr -= k;
        damageArmy(m, a.id, k, 'siege');
      }
      if (ratio < 1.5) a.morale = Math.max(0, a.morale - 0.08);
    }
    if (le.stuck > 20) {
      for (const a of live) {
        if (world.armies.get(a.id) !== a) continue;
        ax(a).avoid[s.id] = t + 180;
        releaseSiege(m, a);
        a.state = 'idle';
        ax(a).nextPlan = t;
      }
      continue;
    }
    // the walls fall, or the besiegers so outnumber the garrison that they storm them: fight it out
    const storm = ratio >= 6 * (1 + s.fortLevel) && progress >= 40;
    if (progress >= 100 || storm) {
      const alive = live.filter((a) => world.armies.get(a.id) === a);
      if (alive.length === 0) continue;
      if (startAssault(m, alive, s, war, side)) continue;
      if (progress >= 100) capture(m, alive, s, war, side);
    }
  }
}

export function capture(m: Mil, group: Army[], s: Settlement, war: War, side: Side): void {
  const { world, ctx } = m;
  const t = world.tick;
  const lead = group[0];
  const raid = war.cb.kind === 'raid';
  const leaderRealm = leaderOf(war, side);
  const lr = world.realms.get(leaderRealm);
  const occupant = lr && lr.destroyedTick === null ? leaderRealm : lead.realmId;
  const name = s.name;
  const sx = s.x;
  const sy = s.y;
  const sid = s.id;
  const owner = world.realms.get(s.realmId);
  const isCapital = !!owner && owner.capitalId === sid;
  const big = (isCapital && !!owner && owner.rank >= 2) || s.tier >= 3;
  const looter = world.realms.get(lead.realmId);
  const loot = Math.max(0, s.wealth) * (raid ? ctx.rng.range(0.5, 0.8) : ctx.rng.range(0.25, 0.45));
  s.wealth -= loot;
  if (looter) looter.treasury += loot + (raid ? 5 : 0);
  s.siegedBy = null;
  if (!raid) {
    s.occupiedBy = occupant;
    state(world).occ[sid] = {
      warId: war.id,
      by: occupant,
      tick: t,
      garrison: Math.max(10, Math.round(lead.soldiers * 0.06)),
    };
  }
  for (const a of group) {
    a.targetSettlementId = null;
    a.siegeProgress = 0;
    a.state = 'idle';
    a.morale = clamp(a.morale + 8, 0, 100);
    const e = ax(a);
    e.intent = 'none';
    e.nextPlan = t;
    e.stuck = 0;
    if (raid) goToFriendly(m, a, war, side, 'home', 'retreating');
  }
  if (raid) {
    const x = state(world).wars[war.id];
    if (x) x.raidDone = t;
  }
  ctx.events.emit('effect', { kind: 'fire', x: sx, y: sy, radius: 2 });
  ctx.events.emit('effect', { kind: 'smoke', x: sx, y: sy, radius: 3 });
  const attackerName = adj(realmName(world, lead.realmId));
  ctx.chronicle({
    category: 'war',
    importance: big ? 2 : 1,
    text: big ? `${attackerName} forces sack ${name}.` : raid ? `${attackerName} raiders plunder ${name}.` : `${name} falls to ${attackerName} forces.`,
    x: sx,
    y: sy,
    refs: [
      { type: 'settlement', id: sid },
      { type: 'war', id: war.id },
    ],
  });
  ctx.api.society.damageArea(sx, sy, 2, ctx.rng.range(0.15, big ? 0.4 : 0.3), 'sack');
  recomputeScore(m, war);
}

// An assault the attackers won ends in the same occupation / sack as a siege that wore the walls down.
setAssaultHook((m, b, _winner, attackers) => {
  const s = b.settlementId !== null ? m.world.settlements.get(b.settlementId) : undefined;
  const war = activeWar(m.world, b.warId);
  const group = attackers.filter((a) => m.world.armies.get(a.id) === a);
  if (!s || !war || group.length === 0) return;
  const side = sideIn(war, group[0].realmId);
  if (!side) return;
  capture(m, group, s, war, side);
});

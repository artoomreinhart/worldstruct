import type { Ctx, MilitaryApi } from '../core/api';
import { hasPath } from '../core/grid';
import { planArmy } from './ai';
import { damageArmy, disbandArmy, ensureLeader, spawnArmy } from './armies';
import { battlesTick, findEngagements } from './combat';
import { activeWar, ARMY_SPEED, ax, buildHash, createMil, resetCaches, sideIn, state, type Mil } from './mil';
import { stepArmy } from './move';
import { endWar, monthlyWars, removeFromWars } from './peace';
import { onArrive, siegeTick } from './siege';
import { abortBattlesOfWar, resetTactical } from './tactical';
import { marchFactor } from './tech';
import { areAtWar, declareWar, sideOf, strength, warsOf } from './wars';

function dailyTick(m: Mil): void {
  const { world } = m;
  const t = world.tick;
  if (world.armies.size === 0 && m.pendingEnds.length === 0 && world.battles.size === 0) return;
  m.pathBudget = 2;
  m.siegeGroups.clear();
  buildHash(m);
  for (const a of m.list) {
    if (world.armies.get(a.id) !== a) continue;
    const e = ax(a);
    if (a.warId !== null && !activeWar(world, a.warId)) {
      a.warId = null;
      a.state = a.state === 'fighting' ? 'idle' : a.state;
    }
    if ((a.state === 'marching' || a.state === 'retreating' || a.state === 'raiding') && hasPath(a)) {
      const march = ARMY_SPEED * marchFactor(e.tech);
      if (stepArmy(m, a, a.state === 'retreating' ? march * 1.25 : march)) onArrive(m, a);
    }
    if (t >= e.nextPlan && a.state !== 'fighting') planArmy(m, a);
    if (a.state === 'sieging' && a.targetSettlementId !== null) {
      let g = m.siegeGroups.get(a.targetSettlementId);
      if (!g) m.siegeGroups.set(a.targetSettlementId, (g = []));
      g.push(a);
    }
  }
  findEngagements(m);
  battlesTick(m);
  siegeTick(m);
  while (m.pendingEnds.length) {
    const p = m.pendingEnds.shift()!;
    endWar(m, p.warId, p.result);
  }
}

export function install(ctx: Ctx): void {
  const m = createMil(ctx);
  const { events, world } = ctx;

  const api: MilitaryApi = {
    declareWar: (a, d, cb) => declareWar(m, a, d, cb),
    endWar: (id, r) => endWar(m, id, r),
    removeFromWars: (id) => removeFromWars(m, id),
    spawnArmy: (opts) => spawnArmy(m, opts),
    disbandArmy: (id) => disbandArmy(m, id),
    damageArmy: (id, n, cause) => damageArmy(m, id, n, cause),
    strength: (id) => strength(m, id),
    warsOf: (id) => warsOf(m, id),
    areAtWar: (a, b) => areAtWar(m, a, b),
    sideOf: (w, r) => sideOf(m, w, r),
  };
  ctx.api.military = api;

  ctx.addSystem({
    id: 'military',
    daily: () => dailyTick(m),
    monthly: () => monthlyWars(m),
  });

  events.on('worldReady', () => {
    resetCaches(m);
    resetTactical(m);
  });
  // a war that ends (or a realm removed from it) breaks off its tactical battles cleanly
  events.on('warEnded', ({ warId }) => abortBattlesOfWar(m, warId));
  events.on('realmDestroyed', ({ realmId }) => {
    removeFromWars(m, realmId);
    for (const a of [...world.armies.values()]) if (a.realmId === realmId) disbandArmy(m, a.id);
  });
  events.on('settlementDestroyed', ({ settlementId }) => {
    delete state(world).occ[settlementId];
    for (const w of world.wars.values()) {
      if (w.endTick === null && w.cb.targetSettlementIds.includes(settlementId)) {
        w.cb.targetSettlementIds = w.cb.targetSettlementIds.filter((id) => id !== settlementId);
      }
    }
    for (const a of world.armies.values()) {
      const e = ax(a);
      delete e.homes[settlementId];
      if (a.homeSettlementId === settlementId) a.homeSettlementId = null;
      if (a.targetSettlementId === settlementId) {
        a.targetSettlementId = null;
        a.siegeProgress = 0;
        if (a.state === 'sieging' || a.state === 'marching' || a.state === 'raiding') a.state = 'idle';
        e.intent = 'none';
        e.nextPlan = world.tick;
      }
    }
  });
  events.on('settlementTransferred', ({ settlementId, toRealmId }) => {
    const s = world.settlements.get(settlementId);
    if (s) s.occupiedBy = null;
    delete state(world).occ[settlementId];
    for (const a of world.armies.values()) {
      if (a.targetSettlementId !== settlementId) continue;
      const war = activeWar(world, a.warId);
      const mine = war ? sideIn(war, a.realmId) : null;
      const theirs = war ? sideIn(war, toRealmId) : null;
      if (mine && theirs === mine && (a.state === 'sieging' || a.state === 'marching' || a.state === 'raiding')) {
        if (s && s.siegedBy === a.id) s.siegedBy = null;
        a.targetSettlementId = null;
        a.siegeProgress = 0;
        a.state = 'idle';
        ax(a).nextPlan = world.tick;
      }
    }
  });
  events.on('characterDied', ({ characterId }) => {
    for (const a of world.armies.values()) {
      if (a.leaderId !== characterId) continue;
      a.leaderId = null;
      const c = world.characters.get(characterId);
      if (c && c.armyId === a.id) c.armyId = null;
      ensureLeader(m, a);
    }
  });
}


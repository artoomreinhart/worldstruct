// Army movement and pathing helpers.

import { advanceMover, dist, findPath, hasPath, isWater, setPath } from '../core/grid';
import type { Army, Settlement, War } from '../core/types';
import { ARMY_SPEED, ax, controllerSide, num, sideRealms, type Mil, type Side } from './mil';

export type PathRes = 'ok' | 'fail' | 'defer';

/** Give the army a path toward (tx,ty). 'defer' = path budget exhausted this tick, try again next tick. */
export function pathTo(m: Mil, a: Army, tx: number, ty: number, near = 0): PathRes {
  const w = m.world;
  if (dist(a.px, a.py, tx, ty) <= Math.max(near, 0.5)) {
    setPath(a, []);
    return 'ok';
  }
  if (m.pathBudget <= 0) return 'defer';
  m.pathBudget--;
  const realm = w.realms.get(a.realmId);
  const naval = realm ? num(m.ctx.api.culture.modifier(realm.cultureId, 'navalRange')) > 0 : false;
  const startWater = isWater(w, a.y * w.width + a.x);
  let path: number[] | null = null;
  let amph = false;
  if (!naval && !startWater) path = findPath(w, a.x, a.y, tx, ty, { mode: 'land', near, maxNodes: 15000 });
  if (!path) {
    path = findPath(w, a.x, a.y, tx, ty, { mode: 'amphibious', near, maxNodes: 22000 });
    amph = true;
  }
  if (!path) return 'fail';
  setPath(a, path);
  ax(a).amph = amph;
  return 'ok';
}

/** Advance along the path. Returns true when the path was completed this step. */
export function stepArmy(m: Mil, a: Army, speed = ARMY_SPEED): boolean {
  const w = m.world;
  const done = advanceMover(w, a, speed, ax(a).amph ? 'amphibious' : 'land');
  a.embarked = isWater(w, a.y * w.width + a.x);
  return done;
}

export { hasPath };

/** Nearest settlement controlled by `side` in this war (own realm's settlements preferred). */
export function nearestFriendly(m: Mil, a: Army, war: War, side: Side): Settlement | null {
  let best: Settlement | null = null;
  let bd = Infinity;
  for (const rid of sideRealms(war, side)) {
    const r = m.world.realms.get(rid);
    if (!r) continue;
    const pref = rid === a.realmId ? 0.8 : 1;
    for (const sid of r.settlementIds) {
      const s = m.world.settlements.get(sid);
      if (!s || controllerSide(war, s) !== side) continue;
      const d = dist(a.px, a.py, s.x, s.y) * pref;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
  }
  return best;
}

/** Stop besieging: clear the settlement's siegedBy and the army's target. */
export function releaseSiege(m: Mil, a: Army): void {
  if (a.targetSettlementId !== null) {
    const s = m.world.settlements.get(a.targetSettlementId);
    if (s && s.siegedBy === a.id) s.siegedBy = null;
  }
  a.targetSettlementId = null;
  a.siegeProgress = 0;
}

/** Send the army to the nearest friendly settlement (regroup / retreat / go home). Returns false if none. */
export function goToFriendly(m: Mil, a: Army, war: War, side: Side, intent: string, state: Army['state']): boolean {
  const s = nearestFriendly(m, a, war, side);
  const e = ax(a);
  e.intent = intent;
  e.chase = -1;
  releaseSiege(m, a);
  a.state = state;
  if (!s) {
    setPath(a, []);
    a.state = 'idle';
    return false;
  }
  const r = pathTo(m, a, s.x, s.y, 0);
  if (r === 'defer') {
    e.nextPlan = m.world.tick + 1;
    return true;
  }
  if (r === 'fail') {
    setPath(a, []);
    a.state = 'idle';
    return false;
  }
  if (!hasPath(a)) a.state = 'idle';
  return true;
}

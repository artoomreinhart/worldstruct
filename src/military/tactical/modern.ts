// How regiments of the ranged ages (Industrial and later) fight: fire lines that halt at range and
// assault only a shaken enemy, guns that stay back, harassers in loose order, fliers that never
// stop circling, and armour that picks its moment to overrun.

import type { Regiment } from '../../core/types';
import { inForest, standable } from './field';
import { bearingClass } from './resolve';
import { T } from './stats';
import { cohesion, dist, faceToward, isFlier, isRouting, moveTo, nearestEnemy, pickShot, type Ctx } from './steer';
import type { RegExt } from './types';
import { statsOf } from './units';

const ground = (o: Regiment): boolean => !isRouting(o) && !isFlier(o);
const vehicle = (o: Regiment): boolean => {
  const c = statsOf(o).cls;
  return (c === 'armour' || c === 'cav') && ground(o);
};

function hold(r: Regiment, face: Regiment | null): void {
  r.state = 'holding';
  r.targetId = null;
  if (face) faceToward(r, face.x, face.y, 0.25);
}

function openFire(r: Regiment, t: Regiment): void {
  r.targetId = t.id;
  r.state = 'shooting';
  faceToward(r, t.x, t.y, 0.4);
}

/** Is it time for this body of foot to go in with the bayonet? */
function shouldAssault(S: Ctx, r: Regiment, e: RegExt, tgt: Regiment, d: number): boolean {
  if (e.wall || isFlier(tgt) || r.morale < 45) return false;
  const k = statsOf(r);
  // only troops that can actually hurt armour close with it
  if (statsOf(tgt).cls === 'armour' && k.meleeVs.armour < 0.8) return false;
  if (e.ammo <= 0) return true;
  if (tgt.morale < T.ASSAULT_MORALE && d < 2.8) return true;
  const plan = S.be.plan[r.side];
  if (plan === 'hold') return false;
  return S.press[r.side] && d < k.range + 1.8;
}

/** Infantry, anti-armour teams and guards: the fire line. */
export function aiLine(S: Ctx, r: Regiment, e: RegExt): void {
  const k = statsOf(r);
  const near = nearestEnemy(S, r, ground);
  const shot = e.ammo > 0 ? pickShot(S, r, e) : null;
  if (e.wall) {
    if (near && near.d < 1.0) {
      r.targetId = near.o.id;
      r.state = moveTo(S, r, near.o.x, near.o.y, 1) > 0 ? 'advancing' : 'holding';
    } else if (shot) openFire(r, shot);
    else hold(r, near?.o ?? null);
    return;
  }
  const router = nearestEnemy(S, r, (o) => isRouting(o) && !isFlier(o));
  if (router && router.d < 2.0 && r.morale >= 45 && (!near || near.d > 3)) {
    r.targetId = router.o.id;
    moveTo(S, r, router.o.x, router.o.y, 1.35);
    r.state = 'pursuing';
    return;
  }
  // the anti-mounted line goes looking for vehicles
  const prey = r.kind === 'spearmen' ? nearestEnemy(S, r, vehicle) : null;
  const aim = prey && prey.d < k.range + 1.5 ? prey.o : (shot ?? near?.o ?? nearestEnemy(S, r)?.o ?? null);
  if (!aim) return hold(r, null);
  const d = dist(r, aim);
  if (shouldAssault(S, r, e, aim, d)) {
    r.targetId = aim.id;
    const mv = moveTo(S, r, aim.x, aim.y, 1.15);
    r.state = mv > 0 ? (d < 1.9 ? 'charging' : 'advancing') : 'holding';
    return;
  }
  const standoff = k.range * 0.82;
  // a charging enemy is met standing: stop and pour it in
  const charged = near !== null && near.d < standoff + 0.5 && statsOf(near.o).range < 2.2 && (near.o.age ?? 0) === 0;
  if (shot && (charged || d <= standoff)) return openFire(r, shot);
  if (S.be.plan[r.side] === 'hold' && d > k.range + 0.2) return hold(r, aim);
  if (e.ammo <= 0 && !S.press[r.side]) return hold(r, aim);
  const mv = moveTo(S, r, aim.x, aim.y, cohesion(S, r, d), e.ammo > 0 ? standoff * 0.95 : 0);
  if (mv === 0 && shot) return openFire(r, shot);
  r.targetId = shot ? shot.id : aim.id;
  r.state = mv > 0 ? 'advancing' : 'holding';
}

/** Artillery: shell from far back, limber up when anything gets close. */
export function aiGuns(S: Ctx, r: Regiment, e: RegExt): void {
  const k = statsOf(r);
  const near = nearestEnemy(S, r, ground);
  const f = S.fwd[r.side];
  if (near && near.d < 1.7 && !e.wall) {
    moveTo(S, r, r.x - f[0] * 2, r.y - f[1] * 2, 1.15);
    hold(r, near.o);
    return;
  }
  const shot = e.ammo > 0 ? pickShot(S, r, e) : null;
  if (shot) return openFire(r, shot);
  const any = nearestEnemy(S, r);
  if (!any || e.wall || e.ammo <= 0 || S.be.plan[r.side] === 'hold') return hold(r, any?.o ?? null);
  const proj = (r.x - S.b.x) * f[0] + (r.y - S.b.y) * f[1];
  const screened = S.bySide[r.side].some((o) => o !== r && o.state !== 'gone' && !isRouting(o) && S.be.regs[o.id]?.role === 'front');
  if (screened && proj > S.lineProj[r.side] - 1.2) return hold(r, any.o);
  const mv = moveTo(S, r, any.o.x, any.o.y, 0.9, k.range * 0.85);
  r.targetId = null;
  r.state = mv > 0 ? 'advancing' : 'holding';
}

/** A neighbouring patch of woods from which the target is still in range, if there is one. */
function coverSpot(S: Ctx, r: Regiment, tgt: Regiment, range: number): { x: number; y: number } | null {
  if (inForest(S.w, r.x, r.y)) return null;
  for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = Math.round(r.x) + ox;
    const y = Math.round(r.y) + oy;
    if (inForest(S.w, x, y) && standable(S.w, S.b, x, y) && Math.hypot(tgt.x - x, tgt.y - y) < range * 0.92) return { x, y };
  }
  return null;
}

/** Sharpshooters and snipers on foot: loose order ahead of the line, in cover where there is any. */
export function aiLoose(S: Ctx, r: Regiment, e: RegExt): void {
  const k = statsOf(r);
  const near = nearestEnemy(S, r, ground);
  const f = S.fwd[r.side];
  if (near && near.d < Math.min(1.8, k.range * 0.55)) {
    moveTo(S, r, r.x - f[0] * 2, r.y - f[1] * 2, 1.25);
    hold(r, null);
    return;
  }
  const shot = pickShot(S, r, e);
  if (shot) {
    const spot = coverSpot(S, r, shot, k.range);
    if (spot) moveTo(S, r, spot.x, spot.y, 0.9);
    openFire(r, shot);
    return;
  }
  const any = nearestEnemy(S, r);
  if (!any || S.be.plan[r.side] === 'hold') return hold(r, any?.o ?? null);
  const mv = moveTo(S, r, any.o.x, any.o.y, 1.0, k.range * 0.85);
  r.targetId = null;
  r.state = mv > 0 ? 'advancing' : 'holding';
}

/** Out of ammunition, fliers fall back over their own lines, rearm and come again. */
export function aiRearm(S: Ctx, r: Regiment, e: RegExt): void {
  const f = S.fwd[r.side];
  moveTo(S, r, e.hx - f[0], e.hy - f[1], 1.0, 0.2);
  hold(r, nearestEnemy(S, r)?.o ?? null);
  if (++e.quietSteps >= 14) {
    e.quietSteps = 0;
    e.ammo = Math.ceil(statsOf(r).ammo / 2);
  }
}

function pickPrey(S: Ctx, r: Regiment): Regiment | null {
  const k = statsOf(r);
  let best: Regiment | null = null;
  let bs = 0;
  for (const o of S.bySide[1 - r.side]) {
    if (o.state === 'gone' || o.men <= 0) continue;
    let v = (k.vs[statsOf(o).cls] * Math.sqrt(o.men + 20)) / (1 + dist(r, o) * 0.2);
    if (o.kind === 'archers') v *= 1.8;
    else if (o.kind === 'spearmen') v *= 0.55;
    if (isRouting(o)) v *= 0.6;
    if (o.id === r.targetId) v *= 1.3;
    if (v > bs) {
      bs = v;
      best = o;
    }
  }
  return best;
}

/** Fliers and armoured cars: pick on the vulnerable, circle at range, never stand still. */
export function aiHarass(S: Ctx, r: Regiment, e: RegExt): void {
  const k = statsOf(r);
  const prey = pickPrey(S, r);
  if (!prey) return hold(r, null);
  const flies = k.mobility === 'air';
  const near = nearestEnemy(S, r, ground);
  const d = dist(r, prey);
  const orbit = k.range * 0.78;
  let from: Regiment | null = null;
  // wheeled raiders keep clear of anything that could pin them; shaken fliers pull back from the fire
  if (near && ((!flies && near.d < 1.7) || (r.morale < 48 && near.d < orbit))) from = near.o;
  else if (d < orbit * 0.65) from = prey;
  if (from) {
    const a = Math.atan2(r.y - from.y, r.x - from.x);
    moveTo(S, r, r.x + Math.cos(a) * 3, r.y + Math.sin(a) * 3, 1.0);
    if (e.stuck > 1) {
      e.dir = -e.dir;
      moveTo(S, r, r.x + Math.cos(a + e.dir * 1.5) * 3, r.y + Math.sin(a + e.dir * 1.5) * 3, 1.0);
    }
  } else if (d > k.range * 0.92) moveTo(S, r, prey.x, prey.y, 1.0);
  else {
    if (S.rng.next() < 0.06 || e.stuck > 1) e.dir = -e.dir;
    const a = Math.atan2(r.y - prey.y, r.x - prey.x) + e.dir * (Math.PI / 2);
    moveTo(S, r, r.x + Math.cos(a) * 3, r.y + Math.sin(a) * 3, flies ? 0.5 : 0.4);
  }
  const shot = d <= k.range ? prey : pickShot(S, r, e);
  r.targetId = shot ? shot.id : prey.id;
  r.state = shot ? 'shooting' : 'advancing';
  if (shot) faceToward(r, shot.x, shot.y, 0.5);
}

/** Armour (and dragoons) in the strike phase: duel with the gun at range, overrun when the odds are good. */
export function aiArmourStrike(S: Ctx, r: Regiment, e: RegExt, tgt: Regiment): void {
  const k = statsOf(r);
  const d = dist(r, tgt);
  const anti = tgt.kind === 'spearmen';
  const charge =
    !isFlier(tgt) &&
    r.morale >= 40 &&
    (isRouting(tgt) ||
      e.ammo <= 0 ||
      d < 1.1 ||
      tgt.kind === 'archers' ||
      (!anti && (tgt.kind === 'skirmishers' || bearingClass(r, tgt) > 0)) ||
      tgt.morale < (anti ? 45 : 62) ||
      S.press[r.side]);
  r.targetId = tgt.id;
  if (charge) {
    const mv = moveTo(S, r, tgt.x, tgt.y, isRouting(tgt) || d < 3 ? 1.3 : 1.0);
    r.state = isRouting(tgt) ? 'pursuing' : d < 2.6 ? 'charging' : mv > 0 ? 'advancing' : 'holding';
    return;
  }
  const shot = e.ammo > 0 ? pickShot(S, r, e) : null;
  if (shot && d <= k.range * 0.85) return openFire(r, shot);
  const mv = moveTo(S, r, tgt.x, tgt.y, 0.9, k.range * 0.78);
  if (mv === 0 && shot) return openFire(r, shot);
  r.targetId = shot ? shot.id : tgt.id;
  r.state = mv > 0 ? 'advancing' : 'holding';
}

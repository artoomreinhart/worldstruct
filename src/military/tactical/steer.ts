// Shared state of one battle sub-step, and the moving and aiming primitives every AI uses.

import type { Rng } from '../../core/rng';
import type { Battle, Regiment, World } from '../../core/types';
import { clamp } from '../../core/util';
import { bankWaypoint, dryPath } from './route';
import { overlapNorm } from './deploy';
import { moveFactor, standable, turnToward } from './field';
import { effectiveRange, type Contact } from './resolve';
import { rext, type BattleExt, type RegExt } from './types';
import { statsOf } from './units';

export interface GeneralFell {
  side: 0 | 1;
  reg: Regiment;
  annihilated: boolean;
}

export interface StepResult {
  generalFell: GeneralFell[];
}

export interface Con {
  o: Regiment;
  c: Contact;
  /** Fraction of my front the other covers. */
  ov: number;
}

export interface Ctx {
  w: World;
  b: Battle;
  be: BattleExt;
  rng: Rng;
  live: Regiment[];
  bySide: [Regiment[], Regiment[]];
  fwd: [[number, number], [number, number]];
  lineProj: [number, number];
  frontPos: [[number, number], [number, number]];
  commit: [boolean, boolean];
  /** Ranged ages: the side's general assault is on. */
  press: [boolean, boolean];
  /** Any regiment on the field belongs to a ranged age. */
  ranged: boolean;
  dmg: Map<Regiment, number>;
  credit: Map<Regiment, Map<Regiment, number>>;
  flank: Map<Regiment, 0 | 1 | 2>;
  flankBy: Map<Regiment, Regiment>;
  shock: Map<Regiment, number>;
  missHit: Set<Regiment>;
  cons: Map<Regiment, Con[]>;
  engagedSide: [number, number];
  newRouters: Regiment[];
  res: StepResult;
}

export const live = (r: Regiment): boolean => r.state !== 'gone' && r.men > 0;
export const isRouting = (r: Regiment): boolean => r.state === 'routing';
export const isMissile = (r: Regiment): boolean => statsOf(r).range > 0;
export const isFlier = (r: Regiment): boolean => statsOf(r).mobility === 'air';
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Try to step toward (tx, ty); slides around obstacles. Returns the distance moved. */
export function moveTo(S: Pick<Ctx, 'w' | 'b' | 'be' | 'bySide' | 'ranged'>, r: Regiment, tx: number, ty: number, spMul: number, stop = 0, faceRate = 0.4): number {
  const e = rext(S.be, r);
  const k = statsOf(r);
  const dx = tx - r.x;
  const dy = ty - r.y;
  const d = Math.hypot(dx, dy);
  if (d <= stop + 1e-3) {
    return 0;
  }
  const router = isRouting(r);
  const speed = k.speed * spMul * Math.pow(S.be.pace ?? 1, 0.6) * moveFactor(S.w, r.x, r.y, k.mobility) * (1 - 0.25 * (r.fatigue / 100));
  let len = Math.min(speed, d - stop);
  let base = Math.atan2(dy, dx);
  if (!router && k.mobility !== 'air') {
    // A shoreline can be concave. Keep following the same connected path even
    // if it initially leads away from the target. Reconsider it when the goal moves.
    let via = e.detour;
    let continueRoute = false;
    if (via) {
      const changed = (tx - via.goalX) ** 2 + (ty - via.goalY) ** 2 > 1.44;
      const clear = dryPath(S.w, r.x, r.y, tx, ty);
      const arrived = (via.x - r.x) ** 2 + (via.y - r.y) ** 2 < 0.02;
      if (changed || clear || arrived || e.stuck > 2 || !dryPath(S.w, r.x, r.y, via.x, via.y)) {
        // At a bend, plan the next leg immediately. Walking straight back into
        // a bay before looking for a route again creates an endless loop.
        continueRoute = !clear && !changed;
        delete e.detour;
        via = undefined;
      }
    }
    if (!via && d > 0.6 && (continueRoute || !dryPath(S.w, r.x, r.y, r.x + dx * len / d, r.y + dy * len / d))) {
      via = bankWaypoint(S.w, S.b, r.x, r.y, tx, ty) ?? undefined;
      if (via) e.detour = via;
    }
    if (via) {
      base = Math.atan2(via.y - r.y, via.x - r.x);
      len = Math.min(speed, Math.hypot(via.x - r.x, via.y - r.y));
    }
  }
  const ox = r.x;
  const oy = r.y;
  // routers and fliers are not held up; only enemies close enough to matter can block anyone else
  const blockable = !router && k.mobility !== 'air';
  const enemies: Regiment[] = [];
  if (blockable) for (const o of S.bySide[1 - r.side]) if (live(o) && Math.abs(o.x - ox) < 3.8 && Math.abs(o.y - oy) < 3.8 && !(S.ranged && isFlier(o))) enemies.push(o);
  for (const off of [0, 0.7, -0.7, 1.4, -1.4]) {
    const ang = base + off;
    const nx = ox + Math.cos(ang) * len;
    const ny = oy + Math.sin(ang) * len;
    if (!standable(S.w, S.b, nx, ny, 0.98) || (k.mobility !== 'air' && !dryPath(S.w, ox, oy, nx, ny))) continue;
    let blocked = false;
    if (blockable) {
      r.x = nx;
      r.y = ny;
      for (const o of enemies) {
        if (overlapNorm(r, o, 0.78) < 0.78) {
          blocked = true;
          break;
        }
      }
      r.x = ox;
      r.y = oy;
    }
    if (blocked) continue;
    r.x = nx;
    r.y = ny;
    r.facing = turnToward(r.facing, router ? ang : base, faceRate);
    e.stuck = 0;
    e.moved = S.b.step;
    return len;
  }
  e.stuck++;
  r.facing = turnToward(r.facing, base, faceRate);
  return 0;
}

export function faceToward(r: Regiment, x: number, y: number, rate = 0.4): void {
  r.facing = turnToward(r.facing, Math.atan2(y - r.y, x - r.x), rate);
}

export function byId(S: Ctx, id: number | null): Regiment | null {
  if (id === null) return null;
  for (const r of S.live) if (r.id === id) return r;
  return null;
}

export function nearestEnemy(S: Ctx, r: Regiment, pred?: (o: Regiment) => boolean): { o: Regiment; d: number } | null {
  let best: Regiment | null = null;
  let bd = Infinity;
  for (const o of S.bySide[1 - r.side]) {
    if (!live(o) || (pred && !pred(o))) continue;
    const d = dist(r, o);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best ? { o: best, d: bd } : null;
}

export function inMelee(S: Ctx, r: Regiment): boolean {
  const c = S.cons.get(r);
  return !!c && c.some((x) => !isRouting(x.o));
}

export function cohesion(S: Ctx, r: Regiment, nearD: number): number {
  if (nearD < 2.4) return 1;
  const f = S.fwd[r.side];
  const proj = (r.x - S.b.x) * f[0] + (r.y - S.b.y) * f[1];
  const lead = proj - S.lineProj[r.side];
  if (lead > 0.35) return clamp(1 - (lead - 0.35) * 0.9, 0.2, 1);
  if (lead < -0.35) return 1.12;
  return 1;
}

/** A staggered attention window keeps units from turning back and forth
 * between two equally good choices. An invalid target is always replaced. */
export function reviewing(b: Battle, r: Regiment): boolean {
  return ((b.step + r.id) & 3) === 0;
}

/** Choose who to shoot at (and mark the target); null if nothing in range. */
export function pickShot(S: Ctx, r: Regiment, e: RegExt): Regiment | null {
  const range = effectiveRange(r, e, S.be);
  const cur = byId(S, r.targetId);
  if (cur && live(cur) && !isRouting(cur) && !reviewing(S.b, r)) {
    const d = dist(r, cur);
    if (d <= range && d >= 0.25) return cur;
  }
  const k = S.ranged ? statsOf(r) : null;
  const modern = (r.age ?? 0) > 0;
  let best: Regiment | null = null;
  let bs = 0;
  for (const o of S.bySide[1 - r.side]) {
    if (!live(o)) continue;
    const d = dist(r, o);
    if (d > range || d < 0.25) continue;
    let v = Math.sqrt(o.men) / (1 + d * 0.15);
    if (!modern && (o.kind === 'cavalry' || o.kind === 'horse_archers')) v *= 1.25;
    // every weapon looks for what it hurts most: anti-armour teams for tanks, riflemen for other foot
    // (with only classic troops on the field every target class counts the same)
    if (k) v *= k.vs[statsOf(o).cls];
    if (isMissile(o)) v *= 1.15;
    if (isRouting(o)) v *= 0.5;
    const cs = S.cons.get(o);
    if (cs && cs.some((x) => x.o.side === r.side && !isRouting(x.o))) v *= 0.55;
    if (o === cur) v *= 1.25;
    if (v > bs) {
      bs = v;
      best = o;
    }
  }
  return best;
}

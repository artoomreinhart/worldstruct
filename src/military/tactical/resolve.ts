// Combat resolution: contact geometry, melee and missile casualties, morale deltas.
// Functions here are pure (no rng, no mutation) so they can be tested directly.

import type { Battle, Regiment, World } from '../../core/types';
import { clamp } from '../../core/util';
import { ageEdge } from '../tech';
import { depthFor, heightAt, inForest, onRiver, wrapAngle } from './field';
import { T } from './stats';
import type { BattleExt, RegExt } from './types';
import { statsOf } from './units';

export interface Contact {
  a: Regiment;
  b: Regiment;
  gap: number;
  /** Fraction of a's front covered by b, and of b's front covered by a (0.15..1). */
  ovA: number;
  ovB: number;
}

/** Gap between the footprints of two regiments (negative = overlapping), via separating axes. */
export function rectGap(a: Regiment, b: Regiment): number {
  return footprintGap(a, b, Infinity);
}

/** The four axes have only two distinct cross-projections. Keep the full precision of the
 * self-projections so ties in saved simulations resolve as before. Contact checks can exit early. */
export function footprintGap(a: Regiment, b: Regiment, cutoff: number, axis?: { x: number; y: number }): number {
  const ca = Math.cos(a.facing), sa = Math.sin(a.facing);
  const cb = Math.cos(b.facing), sb = Math.sin(b.facing);
  const da = depthFor(a.kind, a.men, a.age) / 2, fa = a.frontage / 2;
  const db = depthFor(b.kind, b.men, b.age) / 2, fb = b.frontage / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  const dot = Math.abs(ca * cb + sa * sb);
  const cross = Math.abs(ca * sb - sa * cb);
  const aa = ca * ca + sa * sa;
  const g0 = Math.abs(dx * ca + dy * sa) - aa * da - (dot * db + cross * fb);
  if (g0 > cutoff) return g0;
  const g1 = Math.abs(-dx * sa + dy * ca) - aa * fa - (cross * db + dot * fb);
  if (g1 > cutoff) return g1;
  const bb = cb * cb + sb * sb;
  const g2 = Math.abs(dx * cb + dy * sb) - (dot * da + cross * fa) - bb * db;
  const g3 = Math.abs(-dx * sb + dy * cb) - (cross * da + dot * fa) - bb * fb;
  const gap = Math.max(g0, g1, g2, g3);
  if (axis && gap < cutoff) {
    // Minimum translation axis, oriented from a toward b. It is stable even for identical centres.
    const x = gap === g0 ? ca : gap === g1 ? -sa : gap === g2 ? cb : -sb;
    const y = gap === g0 ? sa : gap === g1 ? ca : gap === g2 ? sb : cb;
    const sign = dx * x + dy * y < 0 ? -1 : 1;
    axis.x = x * sign;
    axis.y = y * sign;
  }
  return gap;
}

/** Fraction of `a`'s front that `b` covers. */
export function frontOverlap(a: Regiment, b: Regiment): number {
  const ca = Math.cos(a.facing);
  const sa = Math.sin(a.facing);
  const cb = Math.cos(b.facing);
  const sb = Math.sin(b.facing);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lat = -dx * sa + dy * ca;
  const hbx = depthFor(b.kind, b.men, b.age) / 2;
  const hby = b.frontage / 2;
  // b's extent along a's lateral axis
  const ux = -sa;
  const uy = ca;
  const ext = Math.abs(cb * ux + sb * uy) * hbx + Math.abs(-sb * ux + cb * uy) * hby;
  const lo = Math.max(-a.frontage / 2, lat - ext);
  const hi = Math.min(a.frontage / 2, lat + ext);
  return clamp((hi - lo) / Math.max(0.3, a.frontage), 0.15, 1);
}

export function contactOf(a: Regiment, b: Regiment): Contact | null {
  // A little release tolerance keeps a pair in contact through a small turn or recoil.
  const engaged = (a.state === 'melee' && a.targetId === b.id) || (b.state === 'melee' && b.targetId === a.id);
  // In the later ages, formations at a distance continue their ranged exchange.
  const ranged = (a.age ?? 0) > 0 && (b.age ?? 0) > 0;
  const reach = ranged ? (engaged ? 0.1 : 0.055) : T.CONTACT_GAP + (engaged ? 0.085 : 0);
  const gap = footprintGap(a, b, reach);
  if (gap > reach) return null;
  return { a, b, gap, ovA: frontOverlap(a, b), ovB: frontOverlap(b, a) };
}

/** How `att` stands relative to `tgt`'s facing: 0 front, 1 flank (> ~60 deg off), 2 rear (> ~120 deg). */
export function bearingClass(att: Regiment, tgt: Regiment): 0 | 1 | 2 {
  const ang = Math.abs(wrapAngle(Math.atan2(att.y - tgt.y, att.x - tgt.x) - tgt.facing));
  return ang > 2.1 ? 2 : ang > 1.05 ? 1 : 0;
}

export const fatigueFactor = (r: Regiment): number => 1 - 0.35 * (r.fatigue / 100);
export const moraleFactor = (r: Regiment): number => 0.7 + 0.3 * (r.morale / 100);

export interface MeleeCtx {
  w: World;
  b: Battle;
  be: BattleExt;
  att: Regiment;
  tgt: Regiment;
  ea: RegExt;
  et: RegExt;
  /** Bearing of the attacker on the target. */
  cls: 0 | 1 | 2;
  /** Fraction of the attacker's front engaged. */
  overlap: number;
  /** Hostile contacts the attacker splits its men over. */
  split: number;
}

/** Terrain and wall multiplier on an attacker's melee. */
function terrainAttack(c: MeleeCtx): number {
  const { w, att, tgt, ea, et, be } = c;
  const ka = statsOf(att);
  let f = 1;
  const dh = clamp(heightAt(w, att.x, att.y) - heightAt(w, tgt.x, tgt.y), -6, 6);
  f *= 1 + dh * 0.03;
  if (ea.chargeLeft > 0 && dh > 0) f *= 1 + dh * 0.04;
  if (onRiver(w, att.x, att.y) && ka.mobility !== 'hover' && ka.mobility !== 'walker') f *= 0.82;
  if (ka.mounted && (inForest(w, att.x, att.y) || inForest(w, tgt.x, tgt.y))) f *= 0.6;
  if (et.wall && !ea.wall) f *= Math.max(0.5, 0.88 - 0.04 * be.fort);
  else if (ea.wall && !et.wall) f *= 1.08;
  return f;
}

/** Expected kills by `att` on a (steady) `tgt` this step. */
export function meleeKills(c: MeleeCtx): number {
  const { att, tgt, ea, et, be } = c;
  const ka = statsOf(att);
  const kt = statsOf(tgt);
  const front = att.frontage * 90;
  const fighting = Math.min(att.men, front) + 0.25 * Math.max(0, att.men - front);
  const eng = (fighting * (0.4 + 0.6 * c.overlap)) / Math.max(1, c.split);
  let atk = ka.atk * ea.q * fatigueFactor(att) * moraleFactor(att) * terrainAttack(c);
  let def = kt.def * et.q * fatigueFactor(tgt) * (0.85 + 0.15 * (tgt.morale / 100));
  if (et.wall) def *= 1 + 0.3 * be.fort + 0.15;
  let mult = 1;
  // kind match-ups
  if (ka.mounted && !kt.mounted) {
    if (att.kind === 'cavalry' && (tgt.kind === 'archers' || tgt.kind === 'skirmishers' || tgt.kind === 'horse_archers')) mult *= 2.0;
    if (c.cls === 0 && kt.antiCav > 0) def *= 1 + kt.antiCav * 0.9;
  }
  if (!ka.mounted && kt.mounted && ka.antiCav > 0) mult *= 1 + ka.antiCav * (c.cls === 0 ? 0.8 : 0.3) * (ea.chargeLeft > 0 || et.chargeLeft > 0 ? 1.25 : 1);
  if (ea.chargeLeft > 0) mult *= 1 + ka.charge * (ea.chargeLeft / 3);
  if (c.cls === 1) mult *= T.FLANK_DMG;
  else if (c.cls === 2) mult *= T.REAR_DMG;
  mult *= ka.meleeVs[kt.cls] * ageEdge(att.age ?? 0, tgt.age ?? 0);
  const ratio = (2 * atk) / (atk + def);
  return eng * T.MELEE_BASE * ratio * mult * (be.luck?.[att.side] ?? 1);
}

/** Kills by `att` on a routing `tgt` it has caught. */
export function pursuitKills(att: Regiment, ea: RegExt, tgt: Regiment, split: number): number {
  const ka = statsOf(att);
  const sp = ka.mounted ? 1.7 : att.kind === 'skirmishers' ? 1.0 : 0.65;
  return ((att.men * 0.6) / Math.max(1, split)) * T.PURSUIT_BASE * sp * fatigueFactor(att) * clamp(ea.q, 0.6, 1.6) * ageEdge(att.age ?? 0, tgt.age ?? 0);
}

export function meleeMoraleHit(cls: 0 | 1 | 2): number {
  return cls === 2 ? T.REAR_MORALE : cls === 1 ? T.FLANK_MORALE : 0;
}

export interface MissileCtx {
  w: World;
  be: BattleExt;
  shooter: Regiment;
  target: Regiment;
  es: RegExt;
  et: RegExt;
  dist: number;
}

/** Arrows loosed in one volley. */
export function arrowsIn(shooter: Regiment): number {
  return shooter.men * 0.9 * (1 - 0.3 * (shooter.fatigue / 100));
}

/** Expected kills of one volley. */
export function missileKills(c: MissileCtx): number {
  if ((c.shooter.age ?? 0) > 0) return fireKills(c);
  const { w, be, shooter, target, es, et, dist } = c;
  const k = statsOf(shooter);
  const range = effectiveRange(shooter, es, be);
  const frac = dist / range;
  const rangeF = frac <= 0.5 ? 1 : 1 - 0.55 * ((frac - 0.5) / 0.5);
  let cover = 1;
  if (inForest(w, target.x, target.y)) cover *= 0.5;
  if (inForest(w, shooter.x, shooter.y)) cover *= 0.8;
  if (et.wall && !es.wall) cover *= Math.max(0.3, 0.7 - 0.06 * be.fort);
  let power = k.power;
  if (es.wall) power *= 1 + 0.18 * be.fort;
  const dh = clamp(heightAt(w, shooter.x, shooter.y) - heightAt(w, target.x, target.y), -6, 6);
  const hF = 1 + dh * 0.033;
  const kt = statsOf(target);
  const moving = target.state === 'charging' ? 0.85 : 1;
  const hits = arrowsIn(shooter) * T.HIT_BASE * power * Math.pow(es.q, 0.7) * rangeF * cover * kt.armour * hF * moving * (0.8 + 0.2 * (shooter.morale / 100)) * (be.luck?.[shooter.side] ?? 1);
  return hits * T.LETHAL * k.vs[kt.cls] * ageEdge(0, target.age ?? 0);
}

/** How much of a ranged-age weapon's effect gets through to a target where it stands (1 = caught in the open). */
export function fireCover(c: MissileCtx): number {
  const { w, be, shooter, target, es, et } = c;
  const kt = statsOf(target);
  if (kt.cls === 'air') return 1;
  let cover = 1;
  if (inForest(w, target.x, target.y)) cover *= kt.cls === 'soft' ? 0.55 : 0.75;
  if (et.wall && !es.wall) cover *= Math.max(0.35, 0.72 - 0.06 * be.fort);
  // foot that has stopped long enough digs in and uses the ground
  else if (kt.cls === 'soft' && (target.age ?? 0) > 0 && (et.still ?? 0) >= T.DIG_IN_STEPS) cover *= T.DUG_IN;
  return cover;
}

/** Rifles, guns and beam weapons: expected kills of one salvo (`interval` steps' worth of fire). */
function fireKills(c: MissileCtx): number {
  const { w, be, shooter, target, es, dist } = c;
  const k = statsOf(shooter);
  const kt = statsOf(target);
  const frac = dist / effectiveRange(shooter, es, be);
  const area = k.shock > 0;
  const rangeF = area || frac <= 0.5 ? 1 : 1 - 0.45 * ((frac - 0.5) / 0.5);
  const cover = fireCover(c) * (inForest(w, shooter.x, shooter.y) && k.cls !== 'air' ? 0.85 : 1);
  const power = k.power * (es.wall ? 1 + 0.12 * be.fort : 1);
  const dh = clamp(heightAt(w, shooter.x, shooter.y) - heightAt(w, target.x, target.y), -6, 6);
  const hF = k.cls === 'air' || kt.cls === 'air' ? 1 : 1 + dh * 0.025;
  // close-packed ranks of an older age are a gift to massed fire, and more so to shellfire
  const ta = target.age ?? 0;
  const packed = ta === 0 ? (area ? 1.4 : 1.12) : ta === 1 && area ? 1.15 : 1;
  const moving = target.state === 'charging' ? 0.85 : 1;
  const men = shooter.men * (1 - 0.3 * (shooter.fatigue / 100));
  return (
    men * T.FIRE_BASE * k.interval * power * Math.pow(es.q, 0.7) * rangeF * cover * kt.armour * k.vs[kt.cls] * packed * hF * moving *
    (0.75 + 0.25 * (shooter.morale / 100)) * (be.luck?.[shooter.side] ?? 1) * ageEdge(shooter.age ?? 0, ta)
  );
}

export function effectiveRange(r: Regiment, e: RegExt, be: BattleExt): number {
  return statsOf(r).range + (e.wall ? 0.35 * be.fort + 0.5 : 0);
}

// The tactical simulation: one sub-step of a battle (AI, movement, contact, casualties, morale).

import type { Rng } from '../../core/rng';
import type { Battle, Regiment, World } from '../../core/types';
import { clamp } from '../../core/util';
import { ageEdge, agePower } from '../tech';
import { dryPath } from './route';
import { formationBodies, separateFormations } from './spacing';
import { distToCentre, frontageFor, nearestStandable, turnToward, wrapAngle } from './field';
import { aiArmourStrike, aiGuns, aiHarass, aiLine, aiLoose, aiRearm } from './modern';
import {
  arrowsIn,
  bearingClass,
  contactOf,
  effectiveRange,
  fireCover,
  meleeKills,
  meleeMoraleHit,
  missileKills,
  pursuitKills,
} from './resolve';
import { T } from './stats';
import {
  byId,
  cohesion,
  dist,
  faceToward,
  inMelee,
  isFlier,
  isMissile,
  isRouting,
  live,
  moveTo,
  nearestEnemy,
  pickShot,
  reviewing,
  type Ctx,
  type StepResult,
} from './steer';
import { rext, type BattleExt, type RegExt } from './types';
import { statsOf } from './units';

export type { GeneralFell, StepResult } from './steer';

function stochRound(rng: Rng, x: number): number {
  const f = Math.floor(x);
  return f + (rng.next() < x - f ? 1 : 0);
}

function markGone(r: Regiment): void {
  r.state = 'gone';
  r.targetId = null;
  if (r.men < 0) r.men = 0;
}

/** Once a formation has broken, avoid drawing the entire line after it.
 * Give priority to the two nearest pursuers, with a margin for an established chase. */
function aheadInPursuit(S: Ctx, r: Regiment, target: Regiment, distance: number): number {
  const limit = r.targetId === target.id ? distance - 0.25 : distance + 0.25;
  if (limit < 0) return 0;
  let ahead = 0;
  for (const a of S.bySide[r.side]) {
    if (a === r || a.state !== 'pursuing' || a.targetId !== target.id) continue;
    if ((a.x - target.x) ** 2 + (a.y - target.y) ** 2 <= limit * limit) ahead++;
  }
  return ahead;
}

/** Prefer a free part of the line and keep the current matchup through small changes in distance. */
function pickMeleeTarget(S: Ctx, r: Regiment): Regiment | null {
  const cur = byId(S, r.targetId);
  let best: Regiment | null = null;
  let bs = Infinity;
  const f = S.fwd[r.side];
  for (const o of S.bySide[1 - r.side]) {
    if (!live(o)) continue;
    const d = dist(r, o);
    const lateral = Math.abs((o.y - r.y) * f[0] - (o.x - r.x) * f[1]);
    let s = d + Math.min(0.95, lateral * 0.38);
    if (isRouting(o)) {
      if (d > 3.2 || r.morale < 40) continue;
      const ahead = aheadInPursuit(S, r, o, d);
      if (ahead >= 2) continue;
      s += (S.be.decidedWinner < 0 ? 0.6 : -0.9) + ahead * 0.88;
    }
    if (isMissile(o)) s -= 0.5;
    if (o.kind === 'cavalry' && r.kind === 'spearmen') s -= 0.4;
    const engaged = S.cons.get(o);
    if (engaged) s += 0.36 * Math.min(3, engaged.length);
    if (o === cur) s -= reviewing(S.b, r) ? 0.56 : 1.16;
    if (s < bs) {
      bs = s;
      best = o;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// AI per role
// ---------------------------------------------------------------------------

function frontPoint(S: Ctx, side: 0 | 1): [number, number] {
  return S.frontPos[side];
}

function aiFront(S: Ctx, r: Regiment, e: RegExt): void {
  const { be } = S;
  const plan = be.plan[r.side];
  const tgt = pickMeleeTarget(S, r);
  if (!tgt) {
    r.targetId = null;
    r.state = 'holding';
    return;
  }
  const d = dist(r, tgt);
  r.targetId = tgt.id;
  if (e.wall && d > 1.0) {
    faceToward(r, tgt.x, tgt.y, 0.3);
    r.state = 'holding';
    return;
  }
  // spears brace against charging cavalry
  if (r.kind === 'spearmen') {
    const cav = nearestEnemy(S, r, (o) => statsOf(o).mounted && !isRouting(o) && o.kind !== 'horse_archers');
    if (cav && cav.d < 2.0 && d > 0.9) {
      faceToward(r, cav.o.x, cav.o.y, 0.5);
      r.state = 'holding';
      return;
    }
  }
  if (isRouting(tgt)) {
    moveTo(S, r, tgt.x, tgt.y, 1.4);
    r.state = 'pursuing';
    return;
  }
  if ((plan === 'hold' || plan === 'kite') && d > 1.7) {
    faceToward(r, tgt.x, tgt.y, 0.3);
    r.state = 'holding';
    return;
  }
  // Carry the deployment lanes forward, then bend into contact. Otherwise the whole row
  // converges on a single point before the first ranks even meet.
  const f = S.fwd[r.side];
  const hx = e.hx - tgt.x, hy = e.hy - tgt.y;
  const lateral = clamp(hy * f[0] - hx * f[1], -1.5, 1.5);
  const lead = (tgt.x - r.x) * f[0] + (tgt.y - r.y) * f[1];
  const lane = lateral * clamp((lead - 1.3) / 2.4, 0, 0.82);
  const mv = moveTo(S, r, tgt.x - lane * f[1], tgt.y + lane * f[0], cohesion(S, r, d));
  r.state = mv > 0 ? 'advancing' : 'holding';
}

function aiReserve(S: Ctx, r: Regiment, e: RegExt): void {
  if (S.commit[r.side]) {
    e.role = 'front';
    if (r.age) aiLine(S, r, e);
    else aiFront(S, r, e);
    return;
  }
  const f = S.fwd[r.side];
  const [fx, fy] = frontPoint(S, r.side);
  // sit behind the line, at its lateral slot
  const lat = (e.hx - S.b.x) * -f[1] + (e.hy - S.b.y) * f[0];
  const bx = fx - f[0] * 2.0 + -f[1] * lat * 0.6;
  const by = fy - f[1] * 2.0 + f[0] * lat * 0.6;
  moveTo(S, r, bx, by, 0.8, 0.15);
  const n = nearestEnemy(S, r);
  if (n) faceToward(r, n.o.x, n.o.y, 0.2);
  r.state = 'holding';
  r.targetId = null;
}

function aiMissile(S: Ctx, r: Regiment, e: RegExt): void {
  const plan = S.be.plan[r.side];
  if (e.ammo <= 0) {
    // out of arrows: join the melee late, or hold
    if (S.b.phase !== 'skirmish' && S.b.phase !== 'deploy' && r.morale > 45 && !e.wall) {
      e.role = 'reserve';
      return aiReserve(S, r, e);
    }
    r.state = 'holding';
    r.targetId = null;
    return;
  }
  const shot = pickShot(S, r, e);
  if (shot) {
    r.targetId = shot.id;
    r.state = 'shooting';
    faceToward(r, shot.x, shot.y, 0.4);
    return;
  }
  r.targetId = null;
  const n = nearestEnemy(S, r);
  if (!n || e.wall || plan === 'hold') {
    r.state = 'holding';
    if (n) faceToward(r, n.o.x, n.o.y, 0.2);
    return;
  }
  // close to range, but stay behind our own front line
  const f = S.fwd[r.side];
  const proj = (r.x - S.b.x) * f[0] + (r.y - S.b.y) * f[1];
  const hasFront = S.bySide[r.side].some((o) => rext(S.be, o).role === 'front' && live(o) && !isRouting(o));
  if (hasFront && proj > S.lineProj[r.side] - 0.65) {
    faceToward(r, n.o.x, n.o.y, 0.2);
    r.state = 'holding';
    return;
  }
  const mv = moveTo(S, r, n.o.x, n.o.y, 0.9, statsOf(r).range * 0.75);
  r.state = mv > 0 ? 'advancing' : 'holding';
}

function aiScreen(S: Ctx, r: Regiment, e: RegExt): void {
  if (e.ammo <= 0) {
    e.role = 'reserve';
    return aiReserve(S, r, e);
  }
  const k = statsOf(r);
  const range = k.range;
  const n = nearestEnemy(S, r);
  if (!n) {
    r.state = 'holding';
    return;
  }
  const threat = nearestEnemy(S, r, (o) => !isMissile(o) && !isRouting(o));
  if (threat && threat.d < 1.15) {
    // fall back behind our line
    const f = S.fwd[r.side];
    moveTo(S, r, r.x - f[0] * 2, r.y - f[1] * 2, 1.25);
    r.state = 'holding';
    r.targetId = null;
    return;
  }
  const shot = pickShot(S, r, e);
  if (shot) {
    r.targetId = shot.id;
    r.state = 'shooting';
    faceToward(r, shot.x, shot.y, 0.5);
    return;
  }
  r.targetId = null;
  const mv = moveTo(S, r, n.o.x, n.o.y, 1.0, range * 0.8);
  r.state = mv > 0 ? 'advancing' : 'holding';
}

function aiKite(S: Ctx, r: Regiment, e: RegExt, k = statsOf(r)): void {
  if (e.ammo <= 0) {
    e.role = 'wing';
    e.phase = 'strike';
    return aiCav(S, r, e);
  }
  const n = nearestEnemy(S, r, (o) => !isRouting(o));
  if (!n) {
    r.state = 'holding';
    return;
  }
  const D = k.range * 0.78;
  const threat = nearestEnemy(S, r, (o) => (statsOf(o).mounted || o.kind === 'skirmishers') && !isRouting(o) && o.kind !== 'horse_archers');
  const away = Math.atan2(r.y - n.o.y, r.x - n.o.x);
  const fleeing = (threat && threat.d < 1.9) || n.d < D - 0.7;
  if (fleeing) {
    const t = threat && threat.d < 1.9 ? threat.o : n.o;
    const a = Math.atan2(r.y - t.y, r.x - t.x);
    moveTo(S, r, r.x + Math.cos(a) * 3, r.y + Math.sin(a) * 3, 1.25);
    if (e.stuck > 1) {
      e.dir = -e.dir;
      moveTo(S, r, r.x + Math.cos(a + e.dir * 1.5) * 3, r.y + Math.sin(a + e.dir * 1.5) * 3, 1.0);
    }
  } else if (n.d > k.range * 0.95) {
    moveTo(S, r, n.o.x, n.o.y, 1.0);
  } else {
    if (S.rng.next() < 0.06 || e.stuck > 1) e.dir = -e.dir;
    const a = away + e.dir * (Math.PI / 2);
    moveTo(S, r, r.x + Math.cos(a) * 3, r.y + Math.sin(a) * 3, 0.45);
  }
  const shot = pickShot(S, r, e);
  r.targetId = shot ? shot.id : null;
  r.state = shot ? 'shooting' : 'advancing';
  if (shot) faceToward(r, shot.x, shot.y, 0.5);
}

function enemyAnchor(S: Ctx, side: 0 | 1): { lat0: number; lat1: number; proj: number; ok: boolean } {
  const f = S.fwd[side];
  const nx = -f[1];
  const ny = f[0];
  let lo = Infinity;
  let hi = -Infinity;
  let pj = 0;
  let n = 0;
  for (const o of S.bySide[1 - side]) {
    if (!live(o)) continue;
    const e = rext(S.be, o);
    if (e.role === 'wing' || e.role === 'kite') continue;
    const lat = (o.x - S.b.x) * nx + (o.y - S.b.y) * ny;
    lo = Math.min(lo, lat - o.frontage / 2);
    hi = Math.max(hi, lat + o.frontage / 2);
    pj += (o.x - S.b.x) * f[0] + (o.y - S.b.y) * f[1];
    n++;
  }
  if (!n) return { lat0: 0, lat1: 0, proj: 0, ok: false };
  return { lat0: lo, lat1: hi, proj: pj / n, ok: true };
}

const TARGET_VALUE: Record<string, number> = { archers: 2.2, skirmishers: 2.0, horse_archers: 2.0, infantry: 1.0, guard: 0.6, spearmen: 0.35, cavalry: 0.95 };

function pickCavTarget(S: Ctx, r: Regiment): Regiment | null {
  const cur = byId(S, r.targetId);
  let best: Regiment | null = null;
  let bs = 0;
  for (const o of S.bySide[1 - r.side]) {
    if (!live(o)) continue;
    const d = dist(r, o);
    if (d > 10) continue;
    let v = TARGET_VALUE[o.kind] ?? 1;
    if (isRouting(o)) {
      const ahead = aheadInPursuit(S, r, o, d);
      if (ahead >= 2) continue;
      v = Math.max(v, 1.8) * 1.3 / (1 + 0.85 * ahead);
    }
    // approach angle: where would we hit it from
    const ang = bearingClass(r, o);
    if (r.age) {
      const k = statsOf(r);
      const cls = statsOf(o).cls;
      v *= (k.vs[cls] + k.meleeVs[cls]) / 2;
      if (o.kind === 'spearmen') v *= ang === 0 ? 0.8 : 1.5;
      else v *= ang === 0 ? 1 : ang === 1 ? 1.5 : 1.9;
    } else if (o.kind === 'spearmen' || o.kind === 'guard') v *= ang === 0 ? 0.5 : ang === 1 ? 2.2 : 3.2;
    else v *= ang === 0 ? 1 : ang === 1 ? 1.6 : 2.2;
    if (S.cons.get(o)?.some((x) => x.o.side === r.side && !isRouting(x.o))) v *= 1.25;
    if (o === cur) v *= reviewing(S.b, r) ? 1.2 : 1.7;
    const sc = (v * Math.sqrt(o.men + 20)) / (1 + d * 0.28);
    if (sc > bs) {
      bs = sc;
      best = o;
    }
  }
  return best;
}

function aiCav(S: Ctx, r: Regiment, e: RegExt): void {
  const { be, b } = S;
  const plan = be.plan[r.side];
  const f = S.fwd[r.side];
  if (e.phase === 'wait') {
    const mounted = nearestEnemy(S, r, (o) => statsOf(o).mounted && !isRouting(o));
    const lineEngaged = S.engagedSide[r.side] > 0 || S.engagedSide[1 - r.side] > 0;
    if (mounted && mounted.d < 3.0) e.phase = 'strike';
    else if (plan === 'envelop' && b.step >= T.DEPLOY_STEPS + 1) e.phase = 'swing';
    else if (lineEngaged || b.step >= T.DEPLOY_STEPS + 14) e.phase = 'swing';
    else {
      const n = nearestEnemy(S, r);
      if (n) faceToward(r, n.o.x, n.o.y, 0.2);
      r.state = 'holding';
      r.targetId = null;
      return;
    }
  }
  if (e.phase === 'swing') {
    // the waypoint tracks the enemy line's end, which moves as the lines close
    const a = enemyAnchor(S, r.side);
    const proj = (r.x - b.x) * f[0] + (r.y - b.y) * f[1];
    const mounted = nearestEnemy(S, r, (o) => statsOf(o).mounted && !isRouting(o));
    if (!a.ok) e.phase = 'strike';
    else {
      const nx = -f[1];
      const ny = f[0];
      const sign = (e.hx - b.x) * nx + (e.hy - b.y) * ny >= 0 ? 1 : -1;
      const nx2 = nx;
      const ny2 = ny;
      const sign2 = sign;
      const lat = sign > 0 ? a.lat1 + 2.2 : a.lat0 - 2.2;
      const wproj = a.proj + (plan === 'envelop' ? 1.8 : -0.1);
      let wx = b.x + f[0] * wproj + nx * lat;
      let wy = b.y + f[1] * wproj + ny * lat;
      const dc = Math.hypot(wx - b.x, wy - b.y);
      if (dc > b.radius * 0.9) {
        wx = b.x + ((wx - b.x) / dc) * b.radius * 0.9;
        wy = b.y + ((wy - b.y) / dc) * b.radius * 0.9;
      }
      const p = nearestStandable(S.w, b, wx, wy);
      e.wx = p.x;
      e.wy = p.y;
      const myLat0 = (r.x - b.x) * nx2 + (r.y - b.y) * ny2;
      const wLat0 = (e.wx - b.x) * nx2 + (e.wy - b.y) * ny2;
      const short = sign2 > 0 ? wLat0 - myLat0 : myLat0 - wLat0;
      const dW = Math.hypot(e.wx - r.x, e.wy - r.y);
      if (dW < 1.3 || e.stuck > 3 || (proj > a.proj + 0.9 && short <= 0.8) || (mounted && mounted.d < 2.2) || b.step > T.DEPLOY_STEPS + 45) e.phase = 'strike';
      else {
        // head for the point, but never cut across the front of the enemy line: sidestep outward first
        let tx = e.wx;
        let ty = e.wy;
        if (short > 0.8) {
          const step = Math.min(short, 2.5);
          tx = r.x + f[0] * 0.9 + nx2 * sign2 * step;
          ty = r.y + f[1] * 0.9 + ny2 * sign2 * step;
        }
        moveTo(S, r, tx, ty, 0.85);
        r.state = 'advancing';
        r.targetId = null;
        return;
      }
    }
  }
  // strike
  // On a wide field the last mobile groups can end up outside each other's
  // local search radius. Regroup on a live opponent instead of waiting for the time limit.
  const tgt = pickCavTarget(S, r) ?? (be.decidedWinner < 0 && b.step >= T.DEPLOY_STEPS + 14
    ? nearestEnemy(S, r, o => !isRouting(o) && !isFlier(o))?.o : null);
  if (!tgt) {
    r.state = 'holding';
    r.targetId = null;
    return;
  }
  if (r.age) return aiArmourStrike(S, r, e, tgt);
  r.targetId = tgt.id;
  const d = dist(r, tgt);
  if (isRouting(tgt)) {
    moveTo(S, r, tgt.x, tgt.y, 1.35);
    r.state = 'pursuing';
  } else if (d < 3.2) {
    moveTo(S, r, tgt.x, tgt.y, 1.35);
    r.state = 'charging';
  } else {
    moveTo(S, r, tgt.x, tgt.y, 1.0);
    r.state = 'advancing';
  }
}

function aiRout(S: Ctx, r: Regiment, e: RegExt): void {
  const f = S.fwd[r.side];
  let vx = -f[0] * 0.9;
  let vy = -f[1] * 0.9;
  const n = nearestEnemy(S, r, (o) => !isRouting(o));
  if (n && n.d < 7) {
    const a = Math.atan2(r.y - n.o.y, r.x - n.o.x);
    vx += Math.cos(a);
    vy += Math.sin(a);
  }
  const l = Math.hypot(vx, vy) || 1;
  const mv = moveTo(S, r, r.x + (vx / l) * 3, r.y + (vy / l) * 3, statsOf(r).mounted ? 1.3 : 1.35, 0, 0.8);
  e.routSteps++;
  r.targetId = null;
  if (mv === 0 && e.stuck >= 3 && distToCentre(S.b, r.x, r.y) > S.b.radius * 0.75) {
    markGone(r);
    return;
  }
  if (distToCentre(S.b, r.x, r.y) > S.b.radius * 0.93) markGone(r); // over the rim: off the field
}

// ---------------------------------------------------------------------------
// the step
// ---------------------------------------------------------------------------

function prepare(world: World, b: Battle, be: BattleExt, rng: Rng): Ctx {
  const lv: Regiment[] = [];
  const bySide: [Regiment[], Regiment[]] = [[], []];
  for (const r of b.regiments) {
    if (r.state === 'gone') continue;
    if (r.men <= 0) {
      markGone(r);
      continue;
    }
    lv.push(r);
    bySide[r.side].push(r);
    const e = rext(be, r);
    e.lastMen = r.men;
    r.frontage = frontageFor(r.kind, r.men, r.age);
  }
  const a0 = [Math.cos(be.axis), Math.sin(be.axis)] as [number, number];
  const fwd: [[number, number], [number, number]] = [a0, [-a0[0], -a0[1]]];
  const lineProj: [number, number] = [0, 0];
  const frontPos: [[number, number], [number, number]] = [[b.x, b.y], [b.x, b.y]];
  for (let s = 0; s < 2; s++) {
    let sum = 0;
    let n = 0;
    let px = 0;
    let py = 0;
    for (const r of bySide[s]) {
      const e = rext(be, r);
      if (e.role !== 'front' || isRouting(r)) continue;
      sum += (r.x - b.x) * fwd[s][0] + (r.y - b.y) * fwd[s][1];
      px += r.x;
      py += r.y;
      n++;
    }
    if (n === 0) {
      for (const r of bySide[s]) {
        if (isRouting(r)) continue;
        sum += (r.x - b.x) * fwd[s][0] + (r.y - b.y) * fwd[s][1];
        px += r.x;
        py += r.y;
        n++;
      }
    }
    lineProj[s] = n ? sum / n : 0;
    if (n) frontPos[s] = [px / n, py / n];
  }
  return {
    w: world,
    b,
    be,
    rng,
    live: lv,
    bySide,
    fwd,
    lineProj,
    frontPos,
    commit: [false, false],
    press: [false, false],
    ranged: lv.some((r) => (r.age ?? 0) > 0),
    dmg: new Map(),
    credit: new Map(),
    flank: new Map(),
    flankBy: new Map(),
    shock: new Map(),
    missHit: new Set(),
    cons: new Map(),
    engagedSide: [0, 0],
    newRouters: [],
    res: { generalFell: [] },
  };
}

function computeContacts(S: Ctx): void {
  S.cons.clear();
  S.engagedSide = [0, 0];
  const [A, B] = S.bySide;
  for (const a of A) {
    if (!live(a) || (S.ranged && isFlier(a))) continue;
    for (const o of B) {
      if (!live(o) || (S.ranged && isFlier(o))) continue;
      // cheap reject
      if (Math.abs(a.x - o.x) > 2.9 || Math.abs(a.y - o.y) > 2.9) continue;
      const c = contactOf(a, o);
      if (!c || !dryPath(S.w, a.x, a.y, o.x, o.y)) continue;
      let la = S.cons.get(a);
      if (!la) S.cons.set(a, (la = []));
      la.push({ o, c, ov: c.ovA });
      let lo = S.cons.get(o);
      if (!lo) S.cons.set(o, (lo = []));
      lo.push({ o: a, c, ov: c.ovB });
    }
  }
  for (const r of S.live) {
    if (isRouting(r)) continue;
    const cs = S.cons.get(r);
    if (cs && cs.some((x) => !isRouting(x.o))) S.engagedSide[r.side]++;
  }
}

function addDamage(S: Ctx, tgt: Regiment, att: Regiment | null, kills: number): void {
  if (kills <= 0) return;
  S.dmg.set(tgt, (S.dmg.get(tgt) ?? 0) + kills);
  if (att) {
    let m = S.credit.get(tgt);
    if (!m) S.credit.set(tgt, (m = new Map()));
    m.set(att, (m.get(att) ?? 0) + kills);
  }
}

function resolveMelee(S: Ctx): void {
  const { w, b, be } = S;
  for (const a of S.live) {
    if (isRouting(a)) continue;
    const cs = S.cons.get(a);
    if (!cs) continue;
    const steady = cs.filter((x) => !isRouting(x.o));
    const routers = cs.filter((x) => isRouting(x.o));
    const ea = rext(be, a);
    for (const x of steady) {
      const t = x.o;
      const et = rext(be, t);
      const cls = bearingClass(a, t);
      const kills = meleeKills({ w, b, be, att: a, tgt: t, ea, et, cls, overlap: x.ov, split: steady.length });
      addDamage(S, t, a, kills);
      if (cls > 0) {
        const prev = S.flank.get(t) ?? 0;
        if (cls > prev) {
          S.flank.set(t, cls);
          S.flankBy.set(t, a);
        }
      }
      // cavalry impact
      if (ea.chargeLeft === 3 && a.targetId === t.id) {
        const kt = statsOf(t);
        // being overrun by machines from a later age is its own kind of terror
        let hit = (4 + statsOf(a).charge * 3.2) * ageEdge(a.age ?? 0, t.age ?? 0);
        if (cls === 0 && kt.antiCav > 0) {
          hit *= 0.2;
          S.shock.set(a, (S.shock.get(a) ?? 0) - 7 * kt.antiCav);
        }
        if (cls > 0) hit *= 1.4;
        S.shock.set(t, (S.shock.get(t) ?? 0) - hit);
      }
    }
    for (const x of routers) addDamage(S, x.o, a, pursuitKills(a, ea, x.o, routers.length));
  }
}

/** Morale shock of an artillery salvo on what it lands on, and on the regiments around it. */
function shellShock(S: Ctx, shooter: Regiment, t: Regiment, kills: number, acc: number, es: RegExt): void {
  const k = statsOf(shooter);
  const strength = 0.4 + 0.6 * (shooter.men / Math.max(1, shooter.startMen));
  const jolt = (o: Regiment, cover: number): number => {
    const cls = statsOf(o).cls;
    const hard = cls === 'armour' ? 0.35 : cls === 'air' ? 0.1 : cls === 'cav' ? 1.15 : 1;
    return k.shock * ageEdge(shooter.age ?? 0, o.age ?? 0) * hard * cover * strength * acc;
  };
  const cover = (o: Regiment): number => fireCover({ w: S.w, be: S.be, shooter, target: o, es, et: rext(S.be, o), dist: 0 });
  S.shock.set(t, (S.shock.get(t) ?? 0) - jolt(t, cover(t)));
  for (const o of S.bySide[t.side]) {
    if (o === t || !live(o) || isFlier(o) !== isFlier(t)) continue;
    const d = dist(t, o);
    if (d >= k.splash) continue;
    const near = 1 - 0.6 * (d / k.splash);
    const c = cover(o);
    // packed formations of an older age take more of the blast
    addDamage(S, o, shooter, kills * 0.22 * near * c * ((o.age ?? 0) === 0 ? 1.3 : 1));
    S.shock.set(o, (S.shock.get(o) ?? 0) - jolt(o, c) * 0.4 * near);
    S.missHit.add(o);
  }
}

function resolveMissiles(S: Ctx): void {
  const { b, be } = S;
  for (const r of S.live) {
    if (!isMissile(r)) continue;
    const k = statsOf(r);
    const modern = (r.age ?? 0) > 0;
    // muskets onward, anyone not running or hand to hand fires as targets bear; archers must stand to loose
    if (modern ? !live(r) || isRouting(r) : r.state !== 'shooting') continue;
    const e = rext(be, r);
    if (e.ammo <= 0) continue;
    if (inMelee(S, r)) continue;
    if ((b.step + r.id) % k.interval !== 0) continue;
    const moved = modern && e.moved === b.step;
    const acc = moved ? k.moveFire : 1;
    if (acc <= 0) continue;
    let t = byId(S, r.targetId);
    if (modern && (!t || !live(t) || dist(r, t) > effectiveRange(r, e, be) + 0.2)) t = pickShot(S, r, e);
    if (!t) continue;
    const d = dist(r, t);
    if (d > effectiveRange(r, e, be) + 0.2) continue;
    if (modern && !moved && r.state === 'holding') r.state = 'shooting';
    const et = rext(be, t);
    let kills = missileKills({ w: S.w, be, shooter: r, target: t, es: e, et, dist: d }) * acc;
    // missiles into a melee hit friends too
    const friends = (S.cons.get(t) ?? []).filter((x) => x.o.side === r.side && !isRouting(x.o));
    if (friends.length) {
      const share = Math.min(0.24, 0.07 * friends.length + 0.06) * (modern ? 0.5 : 1);
      const ff = kills * share;
      kills -= ff * 0.5;
      for (const x of friends) {
        addDamage(S, x.o, null, ff / friends.length);
        S.missHit.add(x.o);
      }
    }
    addDamage(S, t, r, kills);
    S.missHit.add(t);
    if (k.shock > 0) shellShock(S, r, t, kills, acc, e);
    e.ammo--;
    b.volleys.push({
      fromId: r.id, toId: t.id, fromX: r.x, fromY: r.y, toX: t.x, toY: t.y,
      step: b.step, count: Math.max(1, Math.round(arrowsIn(r) * k.perMan)), proj: k.proj,
    });
    r.fatigue = Math.min(100, r.fatigue + 0.05);
  }
  const keep = S.ranged ? T.VOLLEYS_KEPT_FIRE : T.VOLLEYS_KEPT;
  if (b.volleys.length > keep) b.volleys.splice(0, b.volleys.length - keep);
}

function applyDamage(S: Ctx): void {
  for (const [t, kills] of S.dmg) {
    if (!live(t)) continue;
    const n = Math.min(t.men, stochRound(S.rng, kills));
    if (n <= 0) continue;
    t.men -= n;
    const cr = S.credit.get(t);
    if (cr) {
      let tot = 0;
      for (const v of cr.values()) tot += v;
      for (const [att, v] of cr) {
        const e = rext(S.be, att);
        e.killsF += (n * v) / tot;
        att.kills = Math.floor(e.killsF);
      }
    }
  }
}

function sideShock(S: Ctx, side: 0 | 1, amt: number, except?: Regiment): void {
  for (const r of S.bySide[side]) if (r !== except && live(r)) r.morale = clamp(r.morale + amt, 0, 100);
}

function breakReg(S: Ctx, r: Regiment, e: RegExt): void {
  r.state = 'routing';
  r.targetId = null;
  e.routSteps = 0;
  S.newRouters.push(r);
  // panic spreads to friends nearby
  for (const o of S.bySide[r.side]) {
    if (o === r || !live(o) || isRouting(o)) continue;
    const d = dist(r, o);
    if (d < 4.0) o.morale = clamp(o.morale - (4.5 - d) * 0.8 * (r.men > 60 ? 1 : 0.6), 0, 100);
  }
  if (r.hasGeneral) {
    sideShock(S, r.side, -9, r);
    S.res.generalFell.push({ side: r.side, reg: r, annihilated: false });
  }
}

function updateMorale(S: Ctx): void {
  const { be, b } = S;
  // a rout bleeds: stragglers cut down, scattered, lost on the road
  for (const r of S.live) {
    if (!isRouting(r) || r.men <= 0) continue;
    const n = nearestEnemy(S, r, (o) => !isRouting(o));
    const rate = n && n.d < 6 ? 0.0075 : 0.0025;
    r.men = Math.max(0, r.men - stochRound(S.rng, r.men * rate));
  }
  const menOf: [number, number] = [0, 0];
  for (const r of S.live) menOf[r.side] += r.men;
  for (const r of S.live) {
    const e = rext(be, r);
    if (r.men <= 0) {
      // wiped out
      const side = r.side;
      markGone(r);
      if (r.hasGeneral) {
        S.res.generalFell.push({ side, reg: r, annihilated: true });
        sideShock(S, side, -18, r);
        be.general[side] = false;
      }
      continue;
    }
    const k = statsOf(r);
    const modern = (r.age ?? 0) > 0;
    const cs = S.cons.get(r);
    const steadyCons = cs ? cs.filter((x) => !isRouting(x.o)) : [];
    const lostN = e.lastMen - r.men;
    const lostFrac = lostN / Math.max(1, e.lastMen);
    if (isRouting(r)) {
      // routers keep losing heart; they may rally later
      continue;
    }
    // men who have only ever fought with blades take fire badly; those raised on it do not
    let dm = -lostFrac * 100 * T.CASUALTY_MORALE * (!modern && S.missHit.has(r) && steadyCons.length === 0 ? 1.35 : 1);
    if (lostFrac > 0.03) dm -= (lostFrac - 0.03) * 100 * 1.3;
    const fl = S.flank.get(r) ?? 0;
    if (fl > 0) {
      dm -= meleeMoraleHit(fl);
      const from = S.flankBy.get(r)?.id ?? -1;
      e.flankedSteps = e.flankFrom === from ? e.flankedSteps + 1 : 1;
      e.flankFrom = from;
    } else e.flankedSteps = Math.max(0, e.flankedSteps - 1);
    dm += S.shock.get(r) ?? 0;
    // cascading panic: routers close by
    let nearRout = 0;
    for (const o of S.bySide[r.side]) if (o !== r && isRouting(o) && dist(r, o) < 3.5) nearRout++;
    if (nearRout) dm -= Math.min(1.8, 0.45 * nearRout) * (r.morale > 70 ? 0.6 : 1);
    if (steadyCons.length) {
      e.meleeSteps++;
      dm -= 0.1;
      const ratio = menOf[1 - r.side] / Math.max(1, menOf[r.side]);
      if (ratio > 1.6) dm -= Math.min(0.6, 0.2 * (ratio - 1.6));
      if (e.wall === false && S.be.wallSide === 1 - r.side) dm -= 0.12 * S.be.fort;
      if (lostN === 0) dm += 0.3;
    } else {
      e.meleeSteps = 0;
      if (!S.missHit.has(r)) dm += 0.45 + (be.general[r.side] ? 0.2 : 0);
      else if (modern) dm += T.FIRE_DISCIPLINE;
    }
    if (r.fatigue > 70) dm -= 0.18;
    // An isolated remnant should not regain full morale just by circling the field forever.
    if (b.step > 84 && be.decidedWinner < 0) {
      const strain = Math.min(1, (b.step - 84) / 40);
      const absent = 1 - menOf[r.side] / Math.max(1, b.sides[r.side].startMen);
      dm -= strain * (0.28 + Math.max(0, absent) * 1.35);
    }
    // Experience makes losses a little easier to absorb without making veterans unbreakable.
    if (dm < 0) dm *= clamp(1 - (e.q - 1) * 0.18, 0.84, 1.1);
    r.morale = clamp(r.morale + dm, 0, 100);
    const brk = k.breakAt - (r.hasGeneral ? 4 : 0) - (e.wall ? 4 : 0);
    if (r.morale < brk) breakReg(S, r, e);
  }
  // fatigue
  for (const r of S.live) {
    if (r.state === 'gone') continue;
    let df = -0.3;
    switch (r.state) {
      case 'melee':
        df = 0.55;
        break;
      case 'charging':
      case 'routing':
        df = 0.5;
        break;
      case 'pursuing':
        df = 0.35;
        break;
      case 'advancing':
        df = 0.1;
        break;
      case 'shooting':
        df = 0.05;
        break;
    }
    r.fatigue = clamp(r.fatigue + df, 0, 100);
  }
  // After a side has withdrawn its survivors cannot rejoin a finished contest.
  if (be.decidedWinner >= 0) return;
  for (const r of S.live) {
    if (!isRouting(r) || r.state === 'gone') continue;
    const e = rext(be, r);
    if (e.rallied || e.routSteps < 7 || !be.general[r.side]) continue;
    const n = nearestEnemy(S, r, (o) => !isRouting(o));
    if (n && n.d < 3.2) continue;
    if (S.rng.next() < 0.07) {
      e.rallied = true;
      r.morale = 34;
      r.state = 'holding';
      r.fatigue = Math.min(r.fatigue, 70);
      e.stuck = 0;
    }
  }
}

export interface Assessment {
  men: [number, number];
  steady: [number, number];
  steadyRegs: [number, number];
  routing: [number, number];
}

export function assess(b: Battle): Assessment {
  const a: Assessment = { men: [0, 0], steady: [0, 0], steadyRegs: [0, 0], routing: [0, 0] };
  for (const r of b.regiments) {
    if (r.state === 'gone' || r.men <= 0) continue;
    a.men[r.side] += r.men;
    if (r.state === 'routing') a.routing[r.side] += r.men;
    else {
      a.steady[r.side] += r.men;
      a.steadyRegs[r.side]++;
    }
  }
  return a;
}

/** Ranged ages: a firefight ends when one side goes in. Who may, and when. */
function updatePress(S: Ctx): void {
  const power: [number, number] = [0, 0];
  for (const r of S.live) if (!isRouting(r)) power[r.side] += r.men * (0.5 + r.morale / 200) * rext(S.be, r).q * agePower(r.age ?? 0);
  const t = S.b.step - T.DEPLOY_STEPS;
  for (const s of [0, 1] as const) {
    const o = (1 - s) as 0 | 1;
    S.press[s] = (t >= 24 && power[s] >= 1.5 * power[o]) || (t >= 60 && power[s] >= 1.05 * power[o]) || t >= 96 || (S.b.kind === 'assault' && s === 0 && t >= 16);
  }
}

function aiRanged(S: Ctx, r: Regiment, e: RegExt): void {
  const flies = isFlier(r);
  if (flies && e.ammo <= 0) return aiRearm(S, r, e);
  switch (e.role) {
    case 'front':
      return aiLine(S, r, e);
    case 'reserve':
      return aiReserve(S, r, e);
    case 'missile':
      return aiGuns(S, r, e);
    case 'screen':
      if (flies) return aiHarass(S, r, e);
      if (e.ammo <= 0) {
        e.role = 'reserve';
        return aiReserve(S, r, e);
      }
      return aiLoose(S, r, e);
    case 'kite':
      if (e.ammo > 0) return aiHarass(S, r, e);
      e.role = 'wing';
      e.phase = 'strike';
      return aiCav(S, r, e);
    case 'wing':
      return aiCav(S, r, e);
  }
}

/** Advance the battle by one sub-step. */
export function stepBattle(world: World, b: Battle, be: BattleExt, rng: Rng): StepResult {
  const S = prepare(world, b, be, rng);
  const deploying = b.step < T.DEPLOY_STEPS;
  if (deploying) {
    const remaining = T.DEPLOY_STEPS - b.step;
    for (const r of S.live) {
      const e = rext(be, r);
      const t = 1 / remaining;
      r.x += (e.hx - r.x) * t;
      r.y += (e.hy - r.y) * t;
      r.state = remaining === 1 ? 'holding' : 'deploying';
    }
    b.phase = 'deploy';
  } else {
    if (b.phase === 'deploy') b.phase = 'skirmish';
    // plan upkeep
    for (const s of [0, 1] as const) if (be.plan[s] === 'hold' && b.step >= be.holdUntil[s]) be.plan[s] = 'advance';
    // reserve commitment
    const asm = assess(b);
    for (let s = 0; s < 2; s++) {
      const startM = Math.max(1, b.sides[s].startMen);
      const lost = 1 - asm.men[s] / startM;
      let wav = false;
      for (const r of S.bySide[s]) if (isRouting(r) && rext(be, r).role !== 'reserve') wav = true;
      S.commit[s] = b.step >= T.DEPLOY_STEPS + 8 && ((b.phase !== 'skirmish' && (wav || lost >= 0.12)) || b.step >= T.DEPLOY_STEPS + 60);
    }
    computeContacts(S);
    if (S.ranged) updatePress(S);
    // AI + movement, rotating the start so no side always moves first
    const n = S.live.length;
    for (let i = 0; i < n; i++) {
      const r = S.live[(i + b.step) % n];
      if (!live(r)) continue;
      const e = rext(be, r);
      if (isRouting(r)) {
        aiRout(S, r, e);
        continue;
      }
      if (r.state === 'melee' && inMelee(S, r)) {
        // already locked in: keep fighting, nudging forward to close any gap
        const cs = S.cons.get(r)!;
        const t = byId(S, r.targetId) ?? cs.find((x) => !isRouting(x.o))?.o;
        const c = t ? cs.find((x) => x.o === t) : undefined;
        if (t && c && !isRouting(t) && c.c.gap > 0.12) moveTo(S, r, t.x, t.y, 0.25, 0);
        continue;
      }
      if (r.age) aiRanged(S, r, e);
      else
        switch (e.role) {
          case 'front':
            aiFront(S, r, e);
            break;
          case 'reserve':
            aiReserve(S, r, e);
            break;
          case 'missile':
            aiMissile(S, r, e);
            break;
          case 'screen':
            aiScreen(S, r, e);
            break;
          case 'kite':
            aiKite(S, r, e);
            break;
          case 'wing':
            aiCav(S, r, e);
            break;
        }
    }
    const bodies = formationBodies(S);
    separateFormations(S, bodies);
    computeContacts(S);
    // states from contact
    let turned = false;
    for (const r of S.live) {
      if (!live(r) || isRouting(r)) continue;
      const e = rext(be, r);
      const cs = S.cons.get(r) ?? [];
      const steady = cs.filter((x) => !isRouting(x.o));
      if (steady.length) {
        // primary target: widest overlap, unless flanked long enough to turn
        let best = steady[0];
        let score = -Infinity;
        for (const x of steady) {
          const previous = x.o.id === r.targetId;
          const value = x.ov - Math.max(0, x.c.gap) * 0.5 + (previous ? 0.56 : 0);
          if (value > score) {
            best = x;
            score = value;
          }
        }
        if (e.flankedSteps >= 3 && e.flankFrom >= 0) {
          const f = steady.find((x) => x.o.id === e.flankFrom);
          if (f) best = f;
        }
        if (steady.length > 1 && best.o.id !== r.targetId && !reviewing(b, r)) {
          const current = steady.find(x => x.o.id === r.targetId);
          if (current) best = current;
        }
        // Latch impact before changing state. Resolution used to look for a charge
        // after every contacting formation had already been switched to melee.
        if (r.state === 'charging' && e.chargeLeft === 0 && e.moved === b.step && statsOf(r).charge > 0) e.chargeLeft = 3;
        r.state = 'melee';
        r.targetId = best.o.id;
        const angle = turnToward(r.facing, Math.atan2(best.o.y - r.y, best.o.x - r.x), 0.34);
        if (!turned && Math.abs(wrapAngle(angle - r.facing)) > 0.1) turned = true;
        r.facing = angle;
        be.lastMelee = b.step;
      } else if (cs.length) {
        if (r.state !== 'charging') r.state = 'pursuing';
        if (!cs.some(x => x.o.id === r.targetId)) r.targetId = cs[0].o.id;
      } else if (r.state === 'melee') r.state = 'holding';
    }
    resolveMelee(S);
    resolveMissiles(S);
    // Pivoting a wide formation can drive one end into a neighbouring rank.
    if (turned) separateFormations(S, bodies, true);
    applyDamage(S);
    updateMorale(S);
    if (S.ranged) {
      for (const r of S.live) {
        const e = rext(be, r);
        e.still = e.moved === b.step ? 0 : (e.still ?? 0) + 1;
      }
    }
    for (const r of S.live) {
      const e = rext(be, r);
      if (e.chargeLeft > 0) e.chargeLeft--;
    }
    // phase
    const asm2 = assess(b);
    if (b.phase === 'skirmish') {
      let pairs = 0;
      for (const r of S.live) if (r.state === 'melee') pairs++;
      // a firefight is the main engagement even before anyone closes
      const fought = S.ranged && asm2.men[0] + asm2.men[1] < 0.93 * (b.sides[0].startMen + b.sides[1].startMen);
      if (pairs >= 2 || fought) b.phase = 'clash';
    }
    if (b.phase === 'rout' && be.decidedWinner < 0 && b.step - be.routAt >= 5 &&
        asm2.steady[0] > 0.7 * asm2.men[0] && asm2.steady[1] > 0.7 * asm2.men[1]) {
      b.phase = 'clash';
    }
    if (b.phase === 'clash' || b.phase === 'skirmish') {
      for (let s = 0; s < 2; s++) {
        if (asm2.men[s] > 0 && asm2.routing[s] / asm2.men[s] >= 0.5) {
          b.phase = 'rout';
          be.routAt = b.step;
        }
      }
    }
  }
  b.step++;
  return S.res;
}


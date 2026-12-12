// Battle lifecycle: creation, reinforcement, the per-tick driver, decisions, endings and cleanup.

import { Biome, BATTLE_STEPS_PER_DAY, MOUNTAIN_LEVEL } from '../../core/constants';
import { setPath } from '../../core/grid';
import type { Army, Battle, BattleRecord, Id, Regiment, Settlement, War } from '../../core/types';
import { clamp, isAlive } from '../../core/util';
import { damageArmy, realmBaseQuality, setLeader } from '../armies';
import {
  activeWar,
  adj,
  ax,
  nearbyArmies,
  realmName,
  sideIn,
  state,
  type Mil,
  type Side,
} from '../mil';
import { goToFriendly, releaseSiege } from '../move';
import { shiftBattleScore, recomputeScore } from '../score';
import { agePower, realmAge, wallsAgainst } from '../tech';
import { regimentsFromArmy, regimentsFromGarrison } from './compose';
import { chooseCentre, deployAssault, deployField, enterField, FIELD_SCALE, radiusFor } from './deploy';
import { heightAt, isLandAt } from './field';
import { assess, stepBattle, type StepResult } from './sim';
import { T } from './stats';
import { statsOf } from './units';
import { bext, rext, tacStore, type BattleExt, type Plan } from './types';

const JOIN_DIST = 3.0;
export const ENDED_KEEP = T.KEEP_DAYS;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

export function canJoin(a: Army, t: number): boolean {
  return !a.embarked && (a.state === 'idle' || a.state === 'marching' || a.state === 'sieging' || a.state === 'raiding') && ax(a).noEngageUntil <= t;
}

/** The active (undecided or still being fought out) battle an army takes part in. */
export function activeBattleOf(m: Mil, armyId: Id): Battle | null {
  for (const b of m.world.battles.values()) {
    if (b.endTick !== null) continue;
    if (b.sides[0].armyIds.includes(armyId) || b.sides[1].armyIds.includes(armyId)) return b;
  }
  return null;
}

function placeName(m: Mil, x: number, y: number): string {
  const { world, ctx } = m;
  const place = ctx.api.society.nearestSettlement(x, y, 12);
  if (place?.name) return place.name;
  const i = Math.round(y) * world.width + Math.round(x);
  const bio = world.biome[i];
  if (world.river[i] >= 2) return 'the Ford';
  if (bio === Biome.Forest || bio === Biome.Taiga || bio === Biome.Rainforest) return 'the Wood';
  if (world.height[i] >= MOUNTAIN_LEVEL) return 'the Pass';
  return 'the Fields';
}

export function newBattleExt(): BattleExt {
  return {
    plan: ['advance', 'advance'],
    holdUntil: [0, 0],
    axis: 0,
    regs: {},
    armies: {},
    general: [false, false],
    decided: -1,
    decidedWinner: -1,
    orderly: false,
    sx: 0,
    sy: 0,
    fort: 0,
    wallSide: -1,
    lastMelee: -1,
    routAt: -1,
    startMen: [0, 0],
  };
}

function personalityOf(m: Mil, leaderId: Id | null): { bold: number; rational: number; martial: number } {
  if (leaderId === null) return { bold: 0, rational: 0, martial: 8 };
  const c = m.world.characters.get(leaderId);
  if (!isAlive(c)) return { bold: 0, rational: 0, martial: 8 };
  let bold = 0;
  let rational = 0;
  try {
    const p = m.ctx.api.characters.personality(leaderId);
    if (p) {
      bold = Number.isFinite(p.boldness) ? p.boldness : 0;
      rational = Number.isFinite(p.rationality) ? p.rationality : 0;
    }
  } catch {
    /* stubbed in tests */
  }
  return { bold, rational, martial: c.skills.martial };
}

function sideLeader(m: Mil, b: Battle, s: 0 | 1): Id | null {
  let best: Army | null = null;
  for (const id of b.sides[s].armyIds) {
    const a = m.world.armies.get(id);
    if (a && a.leaderId !== null && (!best || a.soldiers > best.soldiers)) best = a;
  }
  return best ? best.leaderId : null;
}

function kindShare(b: Battle, s: 0 | 1): Record<string, number> {
  const out: Record<string, number> = {};
  let tot = 0;
  for (const r of b.regiments) {
    if (r.side !== s || r.men <= 0) continue;
    out[r.kind] = (out[r.kind] ?? 0) + r.men;
    tot += r.men;
  }
  for (const k in out) out[k] /= Math.max(1, tot);
  return out;
}

function choosePlans(m: Mil, b: Battle, be: BattleExt): void {
  const { rng } = m.ctx;
  // small skirmishes are over quickly: fewer men, same fury (the "pace" folds into the fortune multiplier)
  const total = b.sides[0].startMen + b.sides[1].startMen;
  const pace = clamp(1 + ((900 - total) / 900) * 1.5, 1, 2.6);
  be.pace = pace;
  be.luck = [pace * (1 + (rng.next() + rng.next() - 1) * 0.2), pace * (1 + (rng.next() + rng.next() - 1) * 0.2)];
  const sh = [kindShare(b, 0), kindShare(b, 1)];
  const ageOf = (s: 0 | 1) => b.regiments.reduce((a, r) => (r.side === s ? Math.max(a, r.age ?? 0) : a), 0);
  const ages = [ageOf(0), ageOf(1)];
  const missile = (s: 0 | 1) => (sh[s].archers ?? 0) + (sh[s].skirmishers ?? 0) * 0.6 + (sh[s].horse_archers ?? 0);
  const avgH = (s: 0 | 1) => {
    let sum = 0;
    let n = 0;
    for (const r of b.regiments) if (r.side === s) {
      sum += heightAt(m.world, r.x, r.y);
      n++;
    }
    return n ? sum / n : 0;
  };
  for (const s of [0, 1] as const) {
    const p = personalityOf(m, sideLeader(m, b, s));
    const cav = sh[s].cavalry ?? 0;
    const ha = sh[s].horse_archers ?? 0;
    const mf = missile(s);
    const em = missile((1 - s) as 0 | 1);
    const high = avgH(s) - avgH((1 - s) as 0 | 1) >= 2;
    let plan: Plan = 'advance';
    const skill = clamp(0.35 + (p.martial - 8) * 0.04, 0.1, 0.9);
    if (ages[0] > 0 || ages[1] > 0) {
      // under firearms nobody waits to be shot to pieces: the outgunned close, equals jockey for ground
      const outgunned = ages[s] < ages[1 - s];
      if (cav >= 0.1 && rng.next() < clamp(0.25 + skill * 0.4 + p.bold * 0.15, 0.1, 0.8)) plan = 'envelop';
      else if (b.kind === 'assault' && s === 1) plan = 'hold';
      else if (!outgunned && ((high && p.bold < 0.5) || (s === 1 && rng.next() < 0.45 - p.bold * 0.3))) plan = 'hold';
      be.plan[s] = plan;
      be.holdUntil[s] = b.kind === 'assault' && s === 1 ? 99999 : T.DEPLOY_STEPS + rng.int(8, 18);
      continue;
    }
    if (ha >= 0.4) plan = 'kite';
    else if (cav >= 0.14 && rng.next() < clamp(0.45 + skill * 0.5 + p.bold * 0.15, 0.2, 0.95)) plan = 'envelop';
    else if (b.kind === 'assault' && s === 1) plan = 'hold';
    else if ((mf >= em * 1.25 + 0.05 && mf >= 0.18 && p.bold < 0.5) || (high && mf >= 0.1) || (s === 1 && mf >= 0.22 && rng.next() < 0.5 - p.bold * 0.3)) plan = 'hold';
    be.plan[s] = plan;
    be.holdUntil[s] = b.kind === 'assault' && s === 1 ? 99999 : T.DEPLOY_STEPS + rng.int(14, 26);
  }
}

function refreshSides(m: Mil, b: Battle, be: BattleExt): void {
  for (const s of [0, 1] as const) {
    let start = 0;
    let loss = 0;
    for (const r of b.regiments) {
      if (r.side !== s) continue;
      start += r.startMen;
      loss += r.startMen - r.men;
    }
    b.sides[s].startMen = start;
    b.sides[s].losses = loss;
    b.sides[s].leaderId = sideLeader(m, b, s);
    be.general[s] = b.regiments.some((r) => r.side === s && r.hasGeneral && r.state !== 'gone' && r.men > 0);
  }
}

function engageArmy(m: Mil, b: Battle, be: BattleExt, a: Army, side: 0 | 1): void {
  const e = ax(a);
  be.armies[a.id] = { start: a.soldiers, paid: 0, side, pre: a.state };
  e.preState = a.state;
  a.state = 'fighting';
  setPath(a, []);
}

// ---------------------------------------------------------------------------
// creation
// ---------------------------------------------------------------------------

/** Create a field battle between two hostile armies (and everyone near them) and deploy it. */
export function startFieldBattle(m: Mil, a0: Army, b0: Army, war: War): Battle | null {
  const { world, ctx } = m;
  const t = world.tick;
  const mx = (a0.px + b0.px) / 2;
  const my = (a0.py + b0.py) / 2;
  const sA = sideIn(war, a0.realmId);
  const sB = sideIn(war, b0.realmId);
  if (!sA || !sB || sA === sB) return null;
  const moving = (x: Army) => x.state === 'marching' || x.state === 'raiding' || x.path.length > x.pathIndex;
  let aggressor: Side = 'attacker';
  if (moving(a0) && !moving(b0)) aggressor = sA;
  else if (moving(b0) && !moving(a0)) aggressor = sB;
  const nearby = nearbyArmies(m, mx, my, JOIN_DIST, []);
  const parts: [Army[], Army[]] = [[], []];
  for (const a of [a0, b0, ...nearby]) {
    if (world.armies.get(a.id) !== a || parts[0].includes(a) || parts[1].includes(a)) continue;
    if (a !== a0 && a !== b0 && !canJoin(a, t)) continue;
    const s = sideIn(war, a.realmId);
    if (!s) continue;
    if (activeBattleOf(m, a.id)) continue;
    parts[s === aggressor ? 0 : 1].push(a);
  }
  if (parts[0].length === 0 || parts[1].length === 0) return null;
  const total = parts[0].concat(parts[1]).reduce((n, a) => n + a.soldiers, 0);
  const radius = radiusFor(total, parts[0].concat(parts[1]).reduce((n, a) => Math.max(n, realmAge(world, a.realmId)), 0));
  const cx = parts[0].concat(parts[1]).reduce((n, a) => n + a.px, 0) / (parts[0].length + parts[1].length);
  const cy = parts[0].concat(parts[1]).reduce((n, a) => n + a.py, 0) / (parts[0].length + parts[1].length);
  let centre = chooseCentre(world, (mx + cx) / 2, (my + cy) / 2, radius);
  if (!isLandAt(world, centre.x, centre.y)) centre = { x: a0.x, y: a0.y };
  const cen = (list: Army[]) => {
    let wsum = 0;
    let x = 0;
    let y = 0;
    for (const a of list) {
      wsum += a.soldiers;
      x += a.px * a.soldiers;
      y += a.py * a.soldiers;
    }
    return { x: x / Math.max(1, wsum), y: y / Math.max(1, wsum) };
  };
  const p0 = cen(parts[0]);
  const p1 = cen(parts[1]);
  const be = newBattleExt();
  be.axis = Math.hypot(p1.x - p0.x, p1.y - p0.y) > 0.05 ? Math.atan2(p1.y - p0.y, p1.x - p0.x) : ctx.rng.next() * Math.PI * 2;
  const lead = (list: Army[]) => list.reduce((x, y) => (y.soldiers > x.soldiers ? y : x));
  const id = ctx.newId();
  const b: Battle = {
    id,
    name: `Battle of ${placeName(m, centre.x, centre.y)}`,
    warId: war.id,
    kind: 'field',
    settlementId: null,
    x: centre.x,
    y: centre.y,
    radius,
    startTick: t,
    endTick: null,
    step: 0,
    phase: 'deploy',
    sides: [
      { realmId: lead(parts[0]).realmId, armyIds: parts[0].map((a) => a.id), leaderId: null, startMen: 0, losses: 0 },
      { realmId: lead(parts[1]).realmId, armyIds: parts[1].map((a) => a.id), leaderId: null, startMen: 0, losses: 0 },
    ],
    regiments: [],
    volleys: [],
    winner: null,
  };
  const regs: [Regiment[], Regiment[]] = [[], []];
  for (const s of [0, 1] as const) {
    for (const a of parts[s]) {
      const allow = clamp(Math.floor((T.MAX_REGIMENTS * a.soldiers) / total), 2, 14);
      engageArmy(m, b, be, a, s);
      regs[s].push(...regimentsFromArmy(m, b, be, a, s, allow));
    }
  }
  tacStore(world).battles[id] = be;
  refreshSides(m, b, be);
  deployField(world, b, be, regs);
  choosePlans(m, b, be);
  syncArmyPositions(m, b);
  world.battles.set(id, b);
  ctx.events.emit('battleStarted', { battleId: id, x: b.x, y: b.y });
  ctx.events.emit('effect', { kind: 'battle', x: Math.round(b.x), y: Math.round(b.y), radius: 2 });
  return b;
}

/** Fight an assault on a settlement: besieging armies against its garrison behind the walls. */
export function startAssault(m: Mil, group: Army[], s: Settlement, war: War, side: Side): Battle | null {
  const { world, ctx } = m;
  const t = world.tick;
  const occ = state(world).occ[s.id];
  const men = Math.round(Math.max(0, s.garrison) + (occ ? Math.max(0, occ.garrison) : 0));
  const armies = group.filter((a) => world.armies.get(a.id) === a && !activeBattleOf(m, a.id));
  if (men < 15 || armies.length === 0) return null;
  void side;
  const defRealm = s.occupiedBy ?? s.realmId;
  const total = armies.reduce((n, a) => n + a.soldiers, 0);
  const attAge = armies.reduce((n, a) => Math.max(n, realmAge(world, a.realmId)), 0);
  const defAge = realmAge(world, defRealm);
  const radius = clamp(5 + Math.sqrt(total) / 22, 5, 7) * (FIELD_SCALE[Math.max(attAge, defAge)] ?? 1);
  const lead = armies.reduce((x, y) => (y.soldiers > x.soldiers ? y : x));
  const ccx = armies.reduce((n, a) => n + a.px, 0) / armies.length;
  const ccy = armies.reduce((n, a) => n + a.py, 0) / armies.length;
  const approach = Math.hypot(ccx - s.x, ccy - s.y) > 0.3 ? Math.atan2(ccy - s.y, ccx - s.x) : ctx.rng.next() * Math.PI * 2;
  const be = newBattleExt();
  be.axis = approach + Math.PI;
  be.sx = s.x;
  be.sy = s.y;
  be.fort = wallsAgainst(s.fortLevel, attAge, defAge);
  be.wallSide = 1;
  const id = ctx.newId();
  const b: Battle = {
    id,
    name: `Storming of ${s.name}`,
    warId: war.id,
    kind: 'assault',
    settlementId: s.id,
    x: s.x,
    y: s.y,
    radius,
    startTick: t,
    endTick: null,
    step: 0,
    phase: 'deploy',
    sides: [
      { realmId: lead.realmId, armyIds: armies.map((a) => a.id), leaderId: null, startMen: 0, losses: 0 },
      { realmId: defRealm, armyIds: [], leaderId: null, startMen: 0, losses: 0 },
    ],
    regiments: [],
    volleys: [],
    winner: null,
  };
  const att: Regiment[] = [];
  for (const a of armies) {
    const allow = clamp(Math.floor((T.MAX_REGIMENTS * 0.7 * a.soldiers) / total), 2, 14);
    engageArmy(m, b, be, a, 0);
    att.push(...regimentsFromArmy(m, b, be, a, 0, allow));
  }
  const owner = world.realms.get(defRealm);
  const def = regimentsFromGarrison(m, b, be, s, defRealm, men, 1, realmBaseQuality(m, owner), s.fortLevel);
  tacStore(world).battles[id] = be;
  refreshSides(m, b, be);
  deployAssault(world, b, be, att, def, approach);
  choosePlans(m, b, be);
  be.plan[1] = 'hold';
  be.holdUntil[1] = 99999;
  syncArmyPositions(m, b);
  world.battles.set(id, b);
  ctx.events.emit('battleStarted', { battleId: id, x: b.x, y: b.y });
  ctx.events.emit('effect', { kind: 'battle', x: Math.round(b.x), y: Math.round(b.y), radius: 2 });
  return b;
}

/** Armies that wander into the field join their side and enter from where they came. */
function reinforce(m: Mil, b: Battle, be: BattleExt, war: War | undefined): void {
  const { world } = m;
  if (!war) return;
  const t = world.tick;
  let liveRegs = 0;
  for (const r of b.regiments) if (r.state !== 'gone' && r.men > 0) liveRegs++;
  const near = nearbyArmies(m, b.x, b.y, b.radius + 1.5, []);
  for (const a of near) {
    if (world.armies.get(a.id) !== a || !canJoin(a, t)) continue;
    if (activeBattleOf(m, a.id)) continue;
    const ws = sideIn(war, a.realmId);
    if (!ws) continue;
    // which battle side is that war side?
    const ref = b.sides[0].realmId;
    const sideOfRef = sideIn(war, ref);
    const s: 0 | 1 = ws === sideOfRef ? 0 : 1;
    const free = T.MAX_REGIMENTS - liveRegs;
    if (free < 2) return;
    const allow = clamp(Math.min(free, Math.floor(a.soldiers / 15)), 2, 14);
    const angle = Math.atan2(a.py - b.y, a.px - b.x);
    b.sides[s].armyIds.push(a.id);
    engageArmy(m, b, be, a, s);
    const regs = regimentsFromArmy(m, b, be, a, s, allow);
    liveRegs += regs.length;
    enterField(world, b, be, regs, angle);
    for (const r of regs) {
      const e = rext(be, r);
      e.phase = 'wait';
    }
    refreshSides(m, b, be);
    syncArmyPositions(m, b);
  }
}

// ---------------------------------------------------------------------------
// syncing with the strategic layer
// ---------------------------------------------------------------------------

function syncArmyPositions(m: Mil, b: Battle): void {
  const { world } = m;
  for (const s of [0, 1] as const) {
    for (const id of b.sides[s].armyIds) {
      const a = world.armies.get(id);
      if (!a) continue;
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (const r of b.regiments) {
        if (r.armyId !== id || r.state === 'gone' || r.men <= 0) continue;
        sx += r.x * r.men;
        sy += r.y * r.men;
        n += r.men;
      }
      if (n > 0) {
        a.px = sx / n;
        a.py = sy / n;
        a.x = Math.round(a.px);
        a.y = Math.round(a.py);
      }
    }
  }
}

/** Set every army's soldiers to its regiments' men and pay any new deaths to homes/war tallies once. */
function syncArmies(m: Mil, b: Battle, be: BattleExt): void {
  const { world } = m;
  for (const key in be.armies) {
    const id = +key;
    const ta = be.armies[id];
    const a = world.armies.get(id);
    if (!a) continue;
    let alive = 0;
    let mor = 0;
    let mw = 0;
    for (const r of b.regiments) {
      if (r.armyId !== id) continue;
      alive += r.men;
      if (r.state !== 'gone' && r.men > 0) {
        mor += r.morale * r.men;
        mw += r.men;
      }
    }
    const unpaid = ta.start - alive - ta.paid;
    if (unpaid > 0) {
      a.soldiers = alive + unpaid;
      ta.paid += unpaid;
      damageArmy(m, id, unpaid, 'battle', true);
    } else a.soldiers = alive;
    if (world.armies.get(id) === a && mw > 0) a.morale = clamp(mor / mw, 0, 100);
  }
  syncArmyPositions(m, b);
  refreshSides(m, b, be);
}

/** Remove men from an army's regiments (god powers, attrition) while it is in a battle. Returns men removed. */
export function damageInBattle(m: Mil, a: Army, deaths: number): number {
  const b = activeBattleOf(m, a.id);
  if (!b) return 0;
  const be = bext(m.world, b);
  if (!be) return 0;
  const { rng } = m.ctx;
  const regs = b.regiments.filter((r) => r.armyId === a.id && r.men > 0);
  let total = regs.reduce((n, r) => n + r.men, 0);
  if (total <= 0) return 0;
  deaths = Math.min(deaths, total);
  let left = deaths;
  const hit = new Map<Regiment, number>();
  // proportional with a random lean so the unlucky regiments suffer most
  const weights = regs.map((r) => r.men * rng.range(0.4, 1.6));
  const wsum = weights.reduce((x, y) => x + y, 0);
  regs.forEach((r, i) => {
    const n = Math.min(r.men, Math.round((deaths * weights[i]) / wsum));
    hit.set(r, n);
    left -= n;
  });
  // settle rounding (or a request bigger than the weights gave): top up / trim regiment by regiment
  for (let pass = 0; left !== 0 && pass < 4; pass++) {
    for (const r of regs) {
      const cur = hit.get(r) ?? 0;
      if (left > 0) {
        const add = Math.min(left, r.men - cur);
        hit.set(r, cur + add);
        left -= add;
      } else if (left < 0) {
        const sub = Math.min(-left, cur);
        hit.set(r, cur - sub);
        left += sub;
      }
      if (left === 0) break;
    }
  }
  let removed = 0;
  for (const [r, n] of hit) {
    if (n <= 0) continue;
    const before = r.men;
    r.men -= n;
    removed += n;
    if (r.state !== 'gone') r.morale = clamp(r.morale - (n / Math.max(1, before)) * 160, 0, 100);
    if (r.men <= 0) {
      r.men = 0;
      const wasGeneral = r.hasGeneral;
      r.state = 'gone';
      if (wasGeneral) generalFell(m, b, be, { side: r.side, reg: r, annihilated: true });
    }
  }
  total = removed;
  const ta = be.armies[a.id];
  if (ta) ta.paid += removed;
  refreshSides(m, b, be);
  return removed;
}

// ---------------------------------------------------------------------------
// leaders
// ---------------------------------------------------------------------------

function generalFell(m: Mil, b: Battle, be: BattleExt, ev: { side: 0 | 1; reg: Regiment; annihilated: boolean }): void {
  const { world, ctx } = m;
  const army = world.armies.get(ev.reg.armyId);
  if (ev.annihilated) ev.reg.hasGeneral = false;
  if (!army || army.leaderId === null) return;
  const lid = army.leaderId;
  const c = world.characters.get(lid);
  if (!isAlive(c)) return;
  const killP = ev.annihilated ? 0.5 : 0.06;
  const hurtP = ev.annihilated ? 0.25 : 0.1;
  const roll = ctx.rng.next();
  const enemyLeader = b.sides[1 - ev.side].leaderId;
  if (roll < killP) {
    setLeader(m, army, null);
    ev.reg.hasGeneral = false;
    // the army learns its general is dead
    for (const r of b.regiments) if (r.armyId === army.id && r.state !== 'gone') r.morale = clamp(r.morale - 10, 0, 100);
    ctx.api.characters.kill(lid, 'battle', enemyLeader);
  } else if (roll < killP + hurtP) ctx.api.characters.addTrait(lid, 'wounded');
  void be;
}

/** End-of-battle fate of an army's leader. Returns true if a ruler died. */
function leaderFate(m: Mil, army: Army, enemyLeaderId: Id | null, lost: boolean): boolean {
  if (army.leaderId === null) return false;
  const c = m.world.characters.get(army.leaderId);
  if (!isAlive(c)) return false;
  const { rng, api } = m.ctx;
  const killP = lost ? 0.05 : 0.015;
  const hurtP = lost ? 0.12 : 0.06;
  const roll = rng.next();
  if (roll < killP) {
    const wasRuler = c.rulerOf !== null;
    const lid = c.id;
    setLeader(m, army, null);
    api.characters.kill(lid, 'battle', enemyLeaderId);
    return wasRuler;
  }
  if (roll < killP + hurtP) api.characters.addTrait(c.id, 'wounded');
  return false;
}

// ---------------------------------------------------------------------------
// the driver
// ---------------------------------------------------------------------------

/** Drop regiments of armies that no longer exist. */
function dropVanished(m: Mil, b: Battle): void {
  const { world } = m;
  for (const r of b.regiments) {
    if (r.armyId < 0 || r.state === 'gone' && r.men <= 0) continue;
    if (!world.armies.has(r.armyId)) {
      r.men = 0;
      r.state = 'gone';
    }
  }
}

function liveCount(b: Battle, s: 0 | 1): number {
  let n = 0;
  for (const r of b.regiments) if (r.side === s && r.state !== 'gone' && r.men > 0) n++;
  return n;
}

function decide(m: Mil, b: Battle, be: BattleExt): void {
  const asm = assess(b);
  const startM: [number, number] = [Math.max(1, b.sides[0].startMen), Math.max(1, b.sides[1].startMen)];
  const collapsed = (s: 0 | 1): boolean => {
    if (asm.steadyRegs[s] === 0) return true;
    if (asm.steady[s] < 0.15 * startM[s]) return true;
    if (b.step >= 84 && asm.steady[s] < 0.3 * startM[s] && asm.steady[s] < 0.58 * asm.steady[1 - s]) return true;
    if (b.regiments.some((r) => (r.age ?? 0) > 0)) {
      // under modern fire a battered army breaks off as a whole, and aircraft alone cannot hold a field
      if (asm.steady[s] < 0.39 * startM[s] && asm.steady[s] < 0.75 * asm.steady[1 - s]) return true;
      if (!b.regiments.some((r) => r.side === s && r.men > 0 && r.state !== 'gone' && r.state !== 'routing' && statsOf(r).mobility !== 'air')) return true;
    }
    const share = asm.routing[s] / Math.max(1, asm.men[s]);
    return share > 0.6 && asm.steady[s] < 0.5 * asm.steady[1 - s];
  };
  if (be.decidedWinner < 0) {
    if (b.step < T.MIN_DECIDE_STEP) return;
    const c0 = collapsed(0);
    const c1 = collapsed(1);
    if (c0 || c1) {
      let w: 0 | 1;
      if (c0 && c1) w = asm.steady[0] !== asm.steady[1] ? (asm.steady[0] > asm.steady[1] ? 0 : 1) : asm.men[0] >= asm.men[1] ? 0 : 1;
      else w = c0 ? 1 : 0;
      be.decidedWinner = w;
      be.decided = b.step;
      if (b.phase !== 'over') b.phase = 'rout';
      be.routAt = b.step;
      // The decision used to affect only bookkeeping. All remaining losing groups now
      // actually leave the field, including reserves that never reached the main line.
      for (const r of b.regiments) {
        if (r.side === w || r.men <= 0 || r.state === 'gone' || r.state === 'routing') continue;
        r.state = 'routing';
        r.targetId = null;
        rext(be, r).routSteps = 0;
      }
      if (liveCount(b, (1 - w) as 0 | 1) === 0) finishBattle(m, b, be, w);
      return;
    }
    const cap = b.kind === 'assault' ? T.MAX_ASSAULT_STEPS : T.MAX_STEPS;
    if (b.step >= cap) {
      // the weaker side withdraws in good order
      const strength = (s: 0 | 1) => {
        let v = 0;
        for (const r of b.regiments) if (r.side === s && r.state !== 'gone') v += r.men * (0.5 + r.morale / 200) * rext(be, r).q * agePower(r.age ?? 0);
        return v;
      };
      let w: 0 | 1 = strength(0) >= strength(1) ? 0 : 1;
      if (b.kind === 'assault') w = 1; // the walls held
      be.orderly = true;
      finishBattle(m, b, be, w);
    }
    return;
  }
  const w = be.decidedWinner as 0 | 1;
  const l = (1 - w) as 0 | 1;
  // pursuit: until the field is empty of losers, or the winners tire
  let reach = false;
  for (const r of b.regiments) {
    if (r.side !== l || r.state === 'gone' || r.men <= 0) continue;
    for (const o of b.regiments) {
      if (o.side !== w || o.state === 'gone' || o.state === 'routing' || o.men <= 0) continue;
      if (Math.hypot(o.x - r.x, o.y - r.y) < 4.5) {
        reach = true;
        break;
      }
    }
    if (reach) break;
  }
  if (b.step - be.decided >= T.PURSUIT_STEPS || liveCount(b, l) === 0 || !reach) finishBattle(m, b, be, w);
}

let stepObserver: ((b: Battle) => void) | null = null;
/** Debug/preview hook called after every sub-step. */
export function setStepObserver(f: ((b: Battle) => void) | null): void {
  stepObserver = f;
}

function runSteps(m: Mil, b: Battle, be: BattleExt): void {
  const { world, ctx } = m;
  for (let i = 0; i < BATTLE_STEPS_PER_DAY && b.endTick === null; i++) {
    const res: StepResult = stepBattle(world, b, be, ctx.rng);
    refreshSides(m, b, be);
    for (const ev of res.generalFell) generalFell(m, b, be, ev);
    if (res.generalFell.length) refreshSides(m, b, be);
    if (b.step >= T.DEPLOY_STEPS) decide(m, b, be);
    if (ctx.renderer) ctx.events.emit('battleStep', b);
    if (stepObserver) stepObserver(b);
  }
}

/** One day of every tactical battle. Called from the daily loop after engagements were found. */
export function tacticalTick(m: Mil): void {
  const { world } = m;
  if (world.battles.size === 0) return;
  const t = world.tick;
  const store = tacStore(world);
  for (const b of [...world.battles.values()]) {
    const be = store.battles[b.id];
    if (b.endTick !== null) {
      if (t >= b.endTick + ENDED_KEEP) {
        world.battles.delete(b.id);
        delete store.battles[b.id];
      }
      continue;
    }
    if (!be) {
      // orphaned (state lost): release the armies and drop it
      b.phase = 'over';
      b.endTick = t;
      b.winner = null;
      releaseAll(m, b, null);
      continue;
    }
    if (b.startTick === t && b.step === 0) continue;
    // validity
    const war = b.warId !== null ? activeWar(world, b.warId) : undefined;
    if (b.warId !== null && !war) {
      abortBattle(m, b);
      continue;
    }
    if (b.kind === 'assault') {
      const s = b.settlementId !== null ? world.settlements.get(b.settlementId) : undefined;
      if (!s) {
        abortBattle(m, b);
        continue;
      }
    }
    dropVanished(m, b);
    if (liveCount(b, 0) === 0 && liveCount(b, 1) === 0) {
      abortBattle(m, b);
      continue;
    }
    syncArmies(m, b, be);
    if (b.kind === 'field') reinforce(m, b, be, war);
    runSteps(m, b, be);
    if (b.endTick === null) syncArmies(m, b, be);
  }
}

/** Clean end without a victor (war ended, realm destroyed, settlement gone, nobody left). */
export function abortBattle(m: Mil, b: Battle): void {
  if (b.endTick !== null) return;
  const be = bext(m.world, b);
  if (be) syncArmies(m, b, be);
  b.phase = 'over';
  b.endTick = m.world.tick;
  b.winner = null;
  for (const r of b.regiments) if (r.state !== 'gone') r.state = 'holding';
  releaseAll(m, b, null);
  if (be) refreshSides(m, b, be);
  if (m.ctx.renderer) m.ctx.events.emit('battleStep', b);
}

/** Abort every active battle of a war (called when the war ends). */
export function abortBattlesOfWar(m: Mil, warId: Id): void {
  for (const b of [...m.world.battles.values()]) if (b.warId === warId && b.endTick === null) abortBattle(m, b);
}

/** Free the armies of a battle: leave 'fighting', restore sieges where still valid. */
function releaseAll(m: Mil, b: Battle, winner: 0 | 1 | null): void {
  const { world } = m;
  const t = world.tick;
  for (const s of [0, 1] as const) {
    for (const id of b.sides[s].armyIds) {
      const a = world.armies.get(id);
      if (!a || a.state !== 'fighting') continue;
      const e = ax(a);
      if (winner === null || winner === s) {
        const sg = a.targetSettlementId !== null ? world.settlements.get(a.targetSettlementId) : undefined;
        if (e.preState === 'sieging' && sg && sg.siegedBy === a.id) a.state = 'sieging';
        else {
          a.state = 'idle';
          e.nextPlan = t;
        }
      } else {
        a.state = 'idle';
        e.nextPlan = t;
      }
      e.role = '';
      e.foe = -1;
    }
  }
}

// ---------------------------------------------------------------------------
// ending
// ---------------------------------------------------------------------------

type AssaultHook = (m: Mil, b: Battle, winner: 0 | 1, attackers: Army[]) => void;
let assaultHook: AssaultHook | null = null;
/** siege.ts registers how an assault victory by the attackers is turned into a capture. */
export function setAssaultHook(h: AssaultHook): void {
  assaultHook = h;
}

export function finishBattle(m: Mil, b: Battle, be: BattleExt, winner: 0 | 1): void {
  const { world, ctx } = m;
  if (b.endTick !== null) return;
  const t = world.tick;
  syncArmies(m, b, be);
  const war = b.warId !== null ? activeWar(world, b.warId) : undefined;
  const loser = (1 - winner) as 0 | 1;
  // final state of the field
  for (const r of b.regiments) {
    if (r.state === 'gone') continue;
    if (r.side === winner) r.state = 'holding';
    else r.state = 'gone';
    r.targetId = null;
  }
  b.winner = winner;
  b.phase = 'over';
  b.endTick = t;
  b.volleys.length = 0;
  refreshSides(m, b, be);
  const enemyLeader = [b.sides[0].leaderId, b.sides[1].leaderId];

  const winArmies: Army[] = [];
  const loseArmies: Army[] = [];
  for (const s of [0, 1] as const) {
    for (const id of b.sides[s].armyIds) {
      const a = world.armies.get(id);
      if (!a) continue;
      (s === winner ? winArmies : loseArmies).push(a);
    }
  }
  let rulerDied = false;
  for (const a of loseArmies) rulerDied = leaderFate(m, a, enemyLeader[winner], true) || rulerDied;
  for (const a of winArmies) rulerDied = leaderFate(m, a, enemyLeader[loser], false) || rulerDied;

  const side = (s: 0 | 1): Side | null => (war ? sideIn(war, b.sides[s].realmId) : null);
  const winSide = side(winner);
  const loseSide = side(loser);

  if (b.kind === 'assault') {
    finishAssaultArmies(m, b, be, winner, war, winArmies, loseArmies);
  } else {
    // losers fall back, winners resume what they were doing
    for (const a of loseArmies) {
      if (world.armies.get(a.id) !== a) continue;
      const e = ax(a);
      e.noEngageUntil = t + 8;
      e.role = '';
      e.foe = -1;
      a.morale = clamp(Math.min(a.morale, 55) * 0.75, 10, 60);
      releaseSiege(m, a);
      if (war && loseSide) goToFriendly(m, a, war, loseSide, 'regroup', 'retreating');
      else a.state = 'idle';
    }
    for (const a of winArmies) {
      if (world.armies.get(a.id) !== a) continue;
      const e = ax(a);
      e.role = '';
      e.foe = -1;
      a.morale = clamp(Math.max(a.morale, 45) + 5, 0, 100);
      const sg = a.targetSettlementId !== null ? world.settlements.get(a.targetSettlementId) : undefined;
      if (e.preState === 'sieging' && sg && sg.siegedBy === a.id) a.state = 'sieging';
      else {
        a.state = 'idle';
        e.nextPlan = t;
      }
    }
  }

  // the record
  const x = Math.round(b.x);
  const y = Math.round(b.y);
  if (war && winSide && loseSide) {
    const attIdx: 0 | 1 = winSide === 'attacker' ? winner : loser;
    const defIdx = (1 - attIdx) as 0 | 1;
    const attLoss = b.sides[attIdx].losses;
    const defLoss = b.sides[defIdx].losses;
    const rec: BattleRecord = {
      tick: t,
      x,
      y,
      attackerRealmId: b.sides[attIdx].realmId,
      defenderRealmId: b.sides[defIdx].realmId,
      attackerLosses: attLoss,
      defenderLosses: defLoss,
      winner: winSide === 'attacker' ? 'attacker' : 'defender',
      name: b.name,
    };
    war.battles.push(rec);
    if (war.battles.length > 60) war.battles.splice(0, war.battles.length - 40);
    const weight = b.kind === 'assault' ? Math.min(6, 1 + (attLoss + defLoss) / 200) : Math.min(12, 2 + (attLoss + defLoss) / 150);
    if (!(b.kind === 'assault' && winner === 0)) shiftBattleScore(m, war, winSide, weight);
    const startTotal = b.sides[0].startMen + b.sides[1].startMen;
    if (rulerDied || startTotal >= 600) {
      const big = startTotal >= 1500 || rulerDied;
      const wr = b.sides[winner].realmId;
      const lr = b.sides[loser].realmId;
      ctx.chronicle({
        category: 'war',
        importance: big ? 2 : 1,
        text: `${b.name}: ${adj(realmName(world, wr))} forces defeat ${realmName(world, lr)}, ${attLoss + defLoss} dead${rulerDied ? ' and a ruler among the fallen' : ''}.`,
        x,
        y,
        refs: [{ type: 'war', id: war.id }],
      });
    }
  }
  ctx.events.emit('effect', { kind: 'battle', x, y, radius: 3 });
  ctx.events.emit('battleEnded', { battleId: b.id, winnerRealmId: b.sides[winner].realmId, loserRealmId: b.sides[loser].realmId });
  ctx.events.emit('battleFought', { warId: b.warId, x, y, winnerRealmId: b.sides[winner].realmId, loserRealmId: b.sides[loser].realmId });
}

function finishAssaultArmies(m: Mil, b: Battle, be: BattleExt, winner: 0 | 1, war: War | undefined, winArmies: Army[], loseArmies: Army[]): void {
  const { world, ctx } = m;
  const t = world.tick;
  const s = b.settlementId !== null ? world.settlements.get(b.settlementId) : undefined;
  // garrison casualties come off the settlement once
  if (s) {
    const defLoss = b.sides[1].losses;
    let survivors = 0;
    for (const r of b.regiments) if (r.side === 1) survivors += r.men;
    const occ = state(world).occ[s.id];
    let left = defLoss;
    if (occ) {
      const d = Math.min(occ.garrison, left);
      occ.garrison -= d;
      left -= d;
    }
    s.garrison = Math.max(0, s.garrison - left);
    if (defLoss > 0) {
      ctx.api.society.applyPopLoss(s.id, defLoss, 'war');
      if (war) {
        const ds = sideIn(war, b.sides[1].realmId);
        if (ds === 'attacker') war.attackerCasualties += defLoss;
        else if (ds === 'defender') war.defenderCasualties += defLoss;
      }
    }
    void survivors;
  }
  if (winner === 0 && s && war) {
    for (const a of winArmies) {
      a.morale = clamp(Math.max(a.morale, 45) + 5, 0, 100);
      ax(a).role = '';
    }
    const sd = sideIn(war, b.sides[0].realmId);
    if (assaultHook && sd && winArmies.length) assaultHook(m, b, 0, winArmies);
    return;
  }
  // the assault failed: the siege is broken
  for (const a of winArmies) {
    a.state = 'idle';
    ax(a).role = '';
    a.morale = clamp(Math.max(a.morale, 45) + 5, 0, 100);
  }
  const attSide = war ? sideIn(war, b.sides[0].realmId) : null;
  for (const a of loseArmies) {
    if (world.armies.get(a.id) !== a) continue;
    const e = ax(a);
    e.noEngageUntil = t + 6;
    e.role = '';
    e.foe = -1;
    if (s) e.avoid[s.id] = t + 150;
    a.morale = clamp(Math.min(a.morale, 50) * 0.7, 10, 55);
    releaseSiege(m, a);
    if (war && attSide) goToFriendly(m, a, war, attSide, 'regroup', 'retreating');
    else a.state = 'idle';
  }
  if (s && war) recomputeScore(m, war);
  void be;
}

/** Called on 'worldReady': nothing is cached, but drop tactical state of battles that no longer exist. */
export function resetTactical(m: Mil): void {
  const store = tacStore(m.world);
  for (const k in store.battles) if (!m.world.battles.has(+k)) delete store.battles[k];
}


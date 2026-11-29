// Scripted mini-simulation of a tactical battle for the render dev harness (the real one lives in src/military).
// Two armies (14 regiments each) deploy, advance, trade arrow volleys, send cavalry round the wings, clash,
// one side breaks and runs, the other pursues; then the battle ends and is deleted from world.battles.
// It writes plain `Battle` / `Regiment` data, stepping `battle.step` BATTLE_STEPS_PER_DAY times per fake day.
// URL params (read here so every dev page shares them): age=0..5 is the tech age of both sides, age2=0..5 gives
// the second side its own. Later ages open fire along the whole line before closing, with matching projectiles.

import { Biome, BATTLE_STEPS_PER_DAY, MAX_TECH_AGE, UNIT_NAMES, type ProjectileKind } from '../../core/constants';
import type { Army, Battle, Regiment, RegimentKind, RegimentState, Settlement, World } from '../../core/types';

const STEPS = BATTLE_STEPS_PER_DAY;
export const BATTLE_ID = 900;

type Role = 'skirm' | 'front' | 'archer' | 'wing' | 'guard';
interface Script {
  reg: Regiment;
  role: Role;
  /** distance behind the line (negative = in front), lateral offset (tiles) */
  row: number;
  v: number;
  idx: number;
  routAt: number;
  uBreak: number;
  vBreak: number;
  enemy: number; // index of the opposing regiment in the other side's list
}

const KIND_FRONTAGE: Record<RegimentKind, number> = {
  infantry: 1.8, spearmen: 1.6, archers: 1.9, skirmishers: 1.6, cavalry: 1.6, horse_archers: 1.4, guard: 1.2,
};
const KIND_MEN: Record<RegimentKind, number> = {
  infantry: 600, spearmen: 500, archers: 400, skirmishers: 250, cavalry: 300, horse_archers: 250, guard: 250,
};

// side layout: [kind, role, row, v]
const LAYOUT: Array<[RegimentKind, Role, number, number]> = [
  ['skirmishers', 'skirm', -1.8, -3], ['skirmishers', 'skirm', -1.8, 3],
  ['spearmen', 'front', 0, -6], ['infantry', 'front', 0, -4], ['infantry', 'front', 0, -2], ['guard', 'guard', 0, 0],
  ['infantry', 'front', 0, 2], ['infantry', 'front', 0, 4], ['spearmen', 'front', 0, 6],
  ['archers', 'archer', 2.2, -3], ['archers', 'archer', 2.2, 3],
  ['cavalry', 'wing', 0.5, -8.2], ['cavalry', 'wing', 0.5, 8.2], ['horse_archers', 'wing', 1.2, -10],
];

/** What each role throws in each age, as the military simulation is expected to report it. */
function projectileFor(age: number, kind: RegimentKind): ProjectileKind {
  const big = kind === 'archers' || kind === 'cavalry';
  if (age <= 0) return 'arrow';
  if (age <= 2) return kind === 'archers' || (age === 2 && big) ? 'shell' : 'bullet';
  if (age === 3) return kind === 'cavalry' ? 'shell' : kind === 'archers' || kind === 'spearmen' || kind === 'horse_archers' ? 'rocket' : 'bullet';
  if (age === 4) return big ? 'plasma' : 'laser';
  return big || kind === 'spearmen' ? 'plasma' : 'laser';
}

function urlAge(name: string): number | undefined {
  if (typeof location === 'undefined') return undefined;
  const v = new URLSearchParams(location.search).get(name);
  return v === null ? undefined : Math.max(0, Math.min(MAX_TECH_AGE, Math.floor(Number(v) || 0)));
}

export interface BattleSim {
  battle: Battle;
  cx: number;
  cy: number;
  /** advance the fake clock by `dtSec` real seconds at `tps` fake days per second */
  update(dtSec: number, tps: number): void;
  /** jump to fake day `d` */
  jump(d: number): void;
  day(): number;
}

/** Share of the box that is open, dry, built-free and level ground (so the lines drape over gentle terrain only). */
function landFraction(world: World, cx: number, cy: number, hx: number, hy: number): number {
  const W = world.width;
  const ci = Math.round(cy) * W + Math.round(cx);
  const h0 = world.height[ci] ?? 0;
  let n = 0;
  let good = 0;
  for (let y = Math.round(cy - hy); y <= cy + hy; y++) {
    for (let x = Math.round(cx - hx); x <= cx + hx; x++) {
      if (x < 0 || y < 0 || x >= W || y >= world.height_) {
        n++;
        continue;
      }
      n++;
      const i = y * W + x;
      const b = world.biome[i];
      if (b > Biome.Lake && b !== Biome.Mountain && b !== Biome.Forest && world.structure[i] === 0 && !world.river[i] && Math.abs(world.height[i] - h0) <= 1) good++;
    }
  }
  return n ? good / n : 0;
}

export function buildBattleSim(world: World, opts: { angle?: number; age?: number; age2?: number } = {}): BattleSim {
  const ageA = opts.age ?? urlAge('age') ?? 0;
  const ages = [ageA, opts.age2 ?? urlAge('age2') ?? ageA];
  // find flat land near a settlement
  const sets = Array.from(world.settlements.values()).sort((a, b) => b.tier - a.tier);
  let best = { x: world.width / 2, y: world.height_ / 2, f: -1, s: null as Settlement | null };
  for (const s of sets) {
    for (let dy = -16; dy <= 16; dy += 2) {
      for (let dx = -16; dx <= 16; dx += 2) {
        const cx = s.x + dx;
        const cy = s.y + dy;
        if (Math.hypot(dx, dy) < 9) continue;
        const f = landFraction(world, cx, cy, 15, 9);
        if (f > best.f + 0.02) best = { x: cx, y: cy, f, s };
      }
    }
    if (best.f > 0.9) break;
  }
  const cx = best.x;
  const cy = best.y;
  const A = opts.angle ?? 0;
  const ca = Math.cos(A);
  const sa = Math.sin(A);
  // dev arena: flatten a meadow (the synthetic terrain is lumpy) with a low ridge behind side 1 and a knoll on one flank
  {
    const W = world.width;
    const h0 = world.height[Math.round(cy) * W + Math.round(cx)];
    for (let y = Math.round(cy) - 20; y <= cy + 20; y++) {
      for (let x = Math.round(cx) - 20; x <= cx + 20; x++) {
        if (x < 1 || y < 1 || x >= W - 1 || y >= world.height_ - 1) continue;
        const dx = x - cx;
        const dy = y - cy;
        const u = ca * dx + sa * dy;
        const v = -sa * dx + ca * dy;
        if (Math.abs(u) > 18 || Math.abs(v) > 13) continue;
        const i = y * W + x;
        world.biome[i] = Biome.Grassland;
        world.flora[i] = 0;
        world.river[i] = 0;
        world.road[i] = 0;
        world.structure[i] = 0;
        world.resource[i] = 0;
        let h = h0;
        if (u > 12.5) h += 1;
        if (u > 15.5) h += 1;
        if (Math.hypot(u + 3, v - 7) < 2.6) h += 1;
        world.height[i] = h;
      }
    }
  }
  // local (u toward side 1, v lateral) -> world
  const wx = (u: number, v: number): number => cx + ca * u - sa * v;
  const wy = (u: number, v: number): number => cy + sa * u + ca * v;

  const template: Army | undefined = Array.from(world.armies.values())[0];
  const mkArmy = (id: number, realmId: number, side: number): Army =>
    ({
      ...(template as Army), id, realmId, name: 'Host ' + id, soldiers: 4000, state: 'fighting', path: [], pathIndex: 0, isRebel: false,
      x: wx(side ? 8 : -8, 0), y: wy(side ? 8 : -8, 0), px: wx(side ? 8 : -8, 0), py: wy(side ? 8 : -8, 0), embarked: false, ext: {},
    }) as Army;
  const armyA = mkArmy(9001, 1, 0);
  const armyB = mkArmy(9002, 3, 1);
  world.armies.set(armyA.id, armyA);
  world.armies.set(armyB.id, armyB);

  const regiments: Regiment[] = [];
  const scripts: Script[][] = [[], []];
  let rid = 1;
  for (let side = 0; side < 2; side++) {
    LAYOUT.forEach(([kind, role, row, v], idx) => {
      const men = KIND_MEN[kind];
      const reg: Regiment = {
        id: rid++, armyId: side ? armyB.id : armyA.id, realmId: side ? 3 : 1, side: side as 0 | 1, kind,
        name: `${idx + 1}th ${UNIT_NAMES[kind][ages[side]]}`, age: ages[side], men, startMen: men, morale: 90, fatigue: 0, x: cx, y: cy, facing: side ? A + Math.PI : A,
        frontage: KIND_FRONTAGE[kind], state: 'deploying', targetId: null, hasGeneral: role === 'guard', kills: 0,
      };
      regiments.push(reg);
      const sv = side ? -v : v; // mirrored so sides face each other
      scripts[side].push({
        reg, role, row, v: sv, idx, routAt: 8.4 + (9.4 - Math.min(8.4, Math.abs(v))) * 0.1 + (role === 'archer' || role === 'skirm' ? 0.4 : 0),
        uBreak: 0, vBreak: 0, enemy: idx,
      });
    });
  }

  const battle: Battle = {
    id: BATTLE_ID, name: 'Battle of ' + (best.s?.name ?? 'Avalon'), warId: null, kind: 'field', settlementId: best.s?.id ?? null,
    x: cx, y: cy, radius: 14, startTick: world.tick, endTick: null, step: 0, phase: 'deploy',
    sides: [
      { realmId: 1, armyIds: [armyA.id], leaderId: null, startMen: 0, losses: 0 },
      { realmId: 3, armyIds: [armyB.id], leaderId: null, startMen: 0, losses: 0 },
    ],
    regiments, volleys: [], winner: null,
  };
  for (const r of regiments) battle.sides[r.side].startMen += r.men;

  // ---- scripted positions in local coordinates (u measured from the centre towards the regiment's own rear)
  const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const frontU = (d: number): number => (d < 2 ? lerp(11, 8, ease(d / 2)) : lerp(8, 0.62, ease((d - 2) / 3.2)));

  function local(sc: Script, d: number): { u: number; v: number } {
    const front = frontU(d);
    switch (sc.role) {
      case 'front':
      case 'guard':
        return { u: front + sc.row, v: sc.v };
      case 'archer':
        return { u: Math.max(front + sc.row, 4.2), v: sc.v };
      case 'skirm': {
        const fwd = Math.max(front + sc.row, 2.6);
        const back = d > 4.4 ? lerp(fwd, 5.0, ease((d - 4.4) / 0.8)) : fwd;
        return { u: back, v: sc.v };
      }
      case 'wing': {
        const sgn = sc.v < 0 ? -1 : 1;
        if (d < 2) return { u: lerp(11, 8, ease(d / 2)) + sc.row, v: sc.v };
        if (d < 4) return { u: lerp(8, 5.2, ease((d - 2) / 2)) + sc.row, v: sc.v + sgn * 0.4 };
        const p = ease((d - 4) / 1.5);
        return { u: lerp(5.2 + sc.row, -2.2, p), v: lerp(sc.v + sgn * 0.4, sgn * 5.4, p) };
      }
    }
  }

  const stateOf = (sc: Script, d: number): RegimentState => {
    const side = sc.reg.side;
    const routing = side === 1 && d >= sc.routAt;
    if (routing) return 'routing';
    if (d < 2) return 'deploying';
    // gunpowder and after: the line, the shock arm and the fast shooters trade fire before closing
    const fireArm = (sc.reg.age ?? 0) > 0 && (sc.role === 'front' || sc.role === 'guard' || sc.role === 'wing');
    if (fireArm && d >= 3.2 && d < 4.7 && (sc.role !== 'wing' || d < 4)) return 'shooting';
    if (side === 0 && d >= 9.6) {
      if (sc.role === 'front' || sc.role === 'wing') return d < 13 ? 'pursuing' : 'holding';
      return d < 13 ? 'advancing' : 'holding';
    }
    switch (sc.role) {
      case 'front':
      case 'guard':
        return d < 4.7 ? 'advancing' : d < 5.4 ? 'charging' : 'melee';
      case 'wing':
        return d < 4 ? 'advancing' : d < 5.5 ? 'charging' : 'melee';
      case 'archer':
        return d < 3.6 ? 'advancing' : 'shooting';
      case 'skirm':
        return d < 3.0 ? 'advancing' : d < 4.4 ? 'shooting' : d < 5.2 ? 'advancing' : 'shooting';
    }
    return 'holding';
  };

  let stepNo = 0;
  let acc = 0;

  function doStep(): void {
    stepNo++;
    battle.step = stepNo;
    const d = stepNo / STEPS;
    const n = LAYOUT.length;
    for (let side = 0; side < 2; side++) {
      for (const sc of scripts[side]) {
        const r = sc.reg;
        if (r.state === 'gone') continue;
        const prevState = r.state;
        const l = local(sc, d);
        let u = l.u;
        let v = l.v;
        const st = stateOf(sc, d);
        r.state = st;
        if (st === 'routing') {
          // run for the rear, drifting outward
          if (prevState !== 'routing') {
            sc.uBreak = l.u;
            sc.vBreak = l.v;
          }
          const t = d - sc.routAt;
          u = sc.uBreak + t * 3.4;
          v = sc.vBreak + Math.sign(sc.vBreak || 1) * t * 0.35;
          r.men = Math.max(0, r.men - r.startMen * 0.006 * (0.4 + Math.random()));
          r.morale = 6;
          if (u > 16.5) {
            r.state = 'gone';
            continue;
          }
        } else if (st === 'pursuing') {
          // the chase runs towards the enemy half from where the line stood when the enemy broke
          const base = local(sc, 9.6);
          u = base.u - (d - 9.6) * (sc.role === 'wing' ? 3.6 : 2.2);
          v = base.v;
        }
        if (st === 'melee' || st === 'charging' || st === 'pursuing' || st === 'shooting') {
          const e = scripts[1 - side][sc.enemy];
          r.targetId = e && e.reg.state !== 'gone' ? e.reg.id : null;
          if (st === 'shooting' && !r.targetId) r.targetId = scripts[1 - side][(sc.enemy + 1) % n].reg.id;
        } else r.targetId = null;
        // own u -> world: side 0 sits at negative axis, side 1 at positive; lateral is mirrored back for side 1
        const lat = side === 0 ? v : -v;
        const uw = side === 0 ? -u : u;
        const x = wx(uw, lat);
        const y = wy(uw, lat);
        const mdx = x - r.x;
        const mdy = y - r.y;
        if (st === 'melee' && r.targetId !== null) {
          const e = regiments.find((q) => q.id === r.targetId);
          if (e) r.facing = Math.atan2(e.y - y, e.x - x);
        } else if (st === 'shooting' && r.targetId !== null) {
          const e = regiments.find((q) => q.id === r.targetId);
          if (e) r.facing = Math.atan2(e.y - y, e.x - x);
        } else if (mdx * mdx + mdy * mdy > 0.0004) {
          r.facing = Math.atan2(mdy, mdx);
        } else r.facing = side ? A + Math.PI : A;
        r.x = x;
        r.y = y;
        // casualties
        if (st === 'melee') {
          const rate = side === 1 ? 0.026 : 0.011;
          const loss = r.startMen * rate * (0.5 + Math.random());
          r.men = Math.max(side === 1 ? 20 : 60, r.men - loss);
          r.morale = Math.max(30, r.morale - 1.5);
        } else if (st === 'advancing' || st === 'charging') {
          if (d > 3.2) r.men = Math.max(10, r.men - r.startMen * 0.002 * Math.random());
        }
      }
    }
    // volleys
    for (let side = 0; side < 2; side++) {
      for (const sc of scripts[side]) {
        const r = sc.reg;
        if (r.state !== 'shooting' || r.targetId === null) continue;
        if ((stepNo + sc.idx * 2 + side) % 3 !== 0) continue;
        const e = regiments.find((q) => q.id === r.targetId);
        if (!e) continue;
        const dx = e.x - r.x;
        const dy = e.y - r.y;
        const dl = Math.hypot(dx, dy) || 1;
        battle.volleys.push({
          fromX: r.x + (dx / dl) * 0.4, fromY: r.y + (dy / dl) * 0.4, toX: e.x, toY: e.y, step: stepNo, count: Math.round(r.men / 5),
          proj: projectileFor(r.age ?? 0, r.kind),
        });
        e.men = Math.max(e.men - r.men * 0.004, 30);
      }
    }
    while (battle.volleys.length > 24) battle.volleys.shift();
    battle.phase = d < 2 ? 'deploy' : d < 5.4 ? 'skirmish' : d < 8.4 ? 'clash' : d < 11.5 ? 'rout' : 'over';
    if (d >= 11.5 && battle.endTick === null) {
      battle.endTick = world.tick;
      battle.winner = 0;
    }
    if (d >= 17 && world.battles.has(BATTLE_ID)) world.battles.delete(BATTLE_ID);
    for (const sd of [0, 1]) {
      battle.sides[sd].losses = scripts[sd].reduce((a, s) => a + (s.reg.startMen - s.reg.men), 0);
    }
  }

  // initial positions at day 0
  world.battles.set(BATTLE_ID, battle);
  doStep();
  for (const sc of [...scripts[0], ...scripts[1]]) {
    // start the deployment from behind the final deploy spot
    sc.reg.state = 'deploying';
  }

  return {
    battle,
    cx,
    cy,
    day: () => stepNo / STEPS,
    jump(d: number) {
      const target = Math.floor(d * STEPS);
      while (stepNo < target) doStep();
    },
    update(dtSec: number, tps: number) {
      acc += dtSec * tps;
      while (acc >= 1) {
        acc -= 1;
        world.tick++;
        for (let s = 0; s < STEPS; s++) doStep();
      }
    },
  };
}

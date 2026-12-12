// Private persistent state of tactical battles (world.ext.military.tac). Plain data only.

import type { Waypoint } from './route';
import type { ArmyState, Battle, Id, Regiment, World } from '../../core/types';

export type Plan = 'advance' | 'hold' | 'envelop' | 'kite';
export type Role = 'front' | 'screen' | 'missile' | 'wing' | 'reserve' | 'kite';
export type CavPhase = 'wait' | 'swing' | 'strike';

export interface RegExt {
  role: Role;
  ammo: number;
  /** Combined quality multiplier (army quality, kind, fort etc.). */
  q: number;
  phase: CavPhase;
  /** Waypoint (cavalry swing). */
  wx: number;
  wy: number;
  chargeLeft: number;
  flankedSteps: number;
  flankFrom: number;
  routSteps: number;
  quietSteps: number;
  rallied: boolean;
  killsF: number;
  /** Garrison regiment fighting behind walls. */
  wall: boolean;
  stuck: number;
  /** Short-lived detour around impassable ground. */
  detour?: Waypoint;
  /** Men at the start of the current step. */
  lastMen: number;
  meleeSteps: number;
  /** Which way the regiment strafes (kiting). */
  dir: number;
  /** Frontage before casualties. */
  f0: number;
  /** Step in which the regiment last moved, and how many steps it has stood still (absent in old saves). */
  moved?: number;
  still?: number;
  /** Home position (deployment slot / wing anchor). */
  hx: number;
  hy: number;
}

export interface TacArmy {
  start: number;
  paid: number;
  side: 0 | 1;
  pre: ArmyState;
}

export interface BattleExt {
  plan: [Plan, Plan];
  /** Step until which a 'hold' plan is kept. */
  holdUntil: [number, number];
  /** Angle of the axis from side 0 toward side 1. */
  axis: number;
  regs: Record<number, RegExt>;
  armies: Record<number, TacArmy>;
  general: [boolean, boolean];
  /** Step at which the decision was made, -1 while undecided. */
  decided: number;
  decidedWinner: -1 | 0 | 1;
  orderly: boolean;
  /** Assault: settlement tile, fortification level (walls) and which side defends. */
  sx: number;
  sy: number;
  fort: number;
  wallSide: -1 | 0 | 1;
  /** Per-side fortune multiplier on damage dealt (rolled at the start). */
  luck?: [number, number];
  /** Tempo of the fight: small skirmishes move and kill faster so they are over in days. */
  pace?: number;
  /** Step of the most recent melee contact. */
  lastMelee: number;
  /** Step at which the 'rout' phase began. */
  routAt: number;
  /** Per-side name for chronicle/records (realm name captured at start). */
  startMen: [number, number];
}

export interface TacStore {
  battles: Record<number, BattleExt>;
}

export function tacStore(world: World): TacStore {
  const mil = (world.ext.military ??= { wars: {}, occ: {} });
  return (mil.tac ??= { battles: {} }) as TacStore;
}

export function bext(world: World, b: Battle): BattleExt | undefined {
  return tacStore(world).battles[b.id];
}

// identity cache: be.regs is a sparse numeric-keyed object, slow to index in hot loops
const extCache = new WeakMap<Regiment, RegExt>();

export function rext(be: BattleExt, r: Regiment): RegExt {
  const hit = extCache.get(r);
  if (hit) return hit;
  let e = be.regs[r.id];
  if (!e) {
    e = be.regs[r.id] = {
      role: 'front',
      ammo: 0,
      q: 1,
      phase: 'wait',
      wx: 0,
      wy: 0,
      chargeLeft: 0,
      flankedSteps: 0,
      flankFrom: -1,
      routSteps: 0,
      quietSteps: 0,
      rallied: false,
      killsF: 0,
      wall: false,
      stuck: 0,
      lastMen: r.men,
      meleeSteps: 0,
      dir: r.id % 2 === 0 ? 1 : -1,
      f0: r.frontage,
      hx: r.x,
      hy: r.y,
    };
  }
  extCache.set(r, e);
  return e;
}

export type { Id };

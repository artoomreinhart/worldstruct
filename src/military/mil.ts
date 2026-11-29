// Shared state, types and helpers of the military module.

import type { Ctx } from '../core/api';
import type { Army, ArmyState, Id, Settlement, War, WarResult, World } from '../core/types';
import { agePower } from './tech';

export const ARMY_SPEED = 0.35;
export const CELL = 4;
export const ENGAGE_DIST = 1.2;

export type Side = 'attacker' | 'defender';
export const otherSide = (s: Side): Side => (s === 'attacker' ? 'defender' : 'attacker');

/** Persistent per-war bookkeeping (world.ext.military.wars[warId]). */
export interface WarExt {
  battleScore: number;
  drift: number;
  /** Tick since which the attacker side holds every decisive target, -1 if not. */
  heldSince: number;
  exhA: number;
  exhD: number;
  brokeA: number;
  brokeD: number;
  raidDone: number;
  stalemateMonths: number;
}

/** Occupation record (world.ext.military.occ[settlementId]). */
export interface Occ {
  warId: Id;
  by: Id;
  tick: number;
  garrison: number;
}

export interface MilState {
  wars: Record<number, WarExt>;
  occ: Record<number, Occ>;
}

export interface ArmyExt {
  v: number;
  /** Home settlement id -> men who came from there and are still alive. */
  homes: Record<number, number>;
  baseQuality: number;
  baseMorale: number;
  /** Tech age of the army's equipment, refreshed as its realm advances. */
  tech: number;
  born: number;
  nextPlan: number;
  intent: string;
  chase: number;
  chaseAt: number;
  amph: boolean;
  role: string;
  foe: number;
  fightStart: number;
  fightEnd: number;
  fightLoss: number;
  fightStartSoldiers: number;
  preState: ArmyState;
  noEngageUntil: number;
  attr: number;
  stuck: number;
  avoid: Record<number, number>;
}

export interface Mil {
  ctx: Ctx;
  world: World;
  strengthCache: Map<number, { t: number; v: number }>;
  /** Wars currently inside endWar (re-entrancy guard for removeFromWars). */
  ending: Set<number>;
  pendingEnds: { warId: number; result: WarResult }[];
  pathBudget: number;
  list: Army[];
  head: Int32Array;
  nxt: Int32Array;
  cellsX: number;
  cellsY: number;
  siegeGroups: Map<number, Army[]>;
  tmp: Army[];
}

export function createMil(ctx: Ctx): Mil {
  const m: Mil = {
    ctx,
    world: ctx.world,
    strengthCache: new Map(),
    ending: new Set(),
    pendingEnds: [],
    pathBudget: 4,
    list: [],
    head: new Int32Array(0),
    nxt: new Int32Array(256),
    cellsX: 0,
    cellsY: 0,
    siegeGroups: new Map(),
    tmp: [],
  };
  resetCaches(m);
  return m;
}

export function resetCaches(m: Mil): void {
  m.strengthCache.clear();
  m.ending.clear();
  m.pendingEnds.length = 0;
  m.siegeGroups.clear();
  m.list.length = 0;
  m.cellsX = Math.max(1, Math.ceil(m.world.width / CELL));
  m.cellsY = Math.max(1, Math.ceil(m.world.height_ / CELL));
  m.head = new Int32Array(m.cellsX * m.cellsY).fill(-1);
  state(m.world);
}

// ---- persistent state accessors ----

export function state(world: World): MilState {
  let s = world.ext.military as MilState | undefined;
  if (!s) s = world.ext.military = { wars: {}, occ: {} };
  if (!s.wars) s.wars = {};
  if (!s.occ) s.occ = {};
  return s;
}

export function wext(world: World, war: War): WarExt {
  const st = state(world);
  let x = st.wars[war.id];
  if (!x) {
    x = st.wars[war.id] = {
      battleScore: 0,
      drift: 0,
      heldSince: -1,
      exhA: 0,
      exhD: 0,
      brokeA: 0,
      brokeD: 0,
      raidDone: -1,
      stalemateMonths: 72 + (war.id % 3) * 12,
    };
  }
  return x;
}

export function ax(a: Army): ArmyExt {
  const e = a.ext as any;
  if (e.v !== 1) {
    e.v = 1;
    e.homes ??= {};
    e.baseQuality ??= a.quality;
    e.baseMorale ??= 70;
    e.born ??= 0;
    e.nextPlan ??= 0;
    e.intent ??= 'none';
    e.chase ??= -1;
    e.chaseAt ??= -100;
    e.amph ??= false;
    e.role ??= '';
    e.foe ??= -1;
    e.fightStart ??= 0;
    e.fightEnd ??= 0;
    e.fightLoss ??= 0;
    e.fightStartSoldiers ??= 0;
    e.preState ??= 'idle';
    e.noEngageUntil ??= 0;
    e.attr ??= 0;
    e.stuck ??= 0;
    e.avoid ??= {};
  }
  e.tech ??= 0;
  return e as ArmyExt;
}

// ---- small helpers ----

export const num = (x: unknown, d = 0): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);

export function sideIn(war: War, realmId: Id): Side | null {
  if (war.attackers.includes(realmId)) return 'attacker';
  if (war.defenders.includes(realmId)) return 'defender';
  return null;
}

export function activeWar(world: World, id: Id | null | undefined): War | undefined {
  if (id === null || id === undefined) return undefined;
  const w = world.wars.get(id);
  return w && w.endTick === null ? w : undefined;
}

/** The war in which the two armies are on opposite sides, or null. */
export function warBetween(world: World, a: Army, b: Army): War | null {
  if (a.realmId === b.realmId) return null;
  for (const wid of [a.warId, b.warId]) {
    const w = activeWar(world, wid);
    if (!w) continue;
    const sa = sideIn(w, a.realmId);
    const sb = sideIn(w, b.realmId);
    if (sa && sb && sa !== sb) return w;
  }
  return null;
}

/** Which side currently controls the settlement (occupier if any, else owner). */
export function controllerSide(war: War, s: Settlement): Side | null {
  if (s.occupiedBy !== null) {
    const o = sideIn(war, s.occupiedBy);
    if (o) return o;
  }
  return sideIn(war, s.realmId);
}

export function sideRealms(war: War, side: Side): Id[] {
  return side === 'attacker' ? war.attackers : war.defenders;
}

export function leaderOf(war: War, side: Side): Id {
  return side === 'attacker' ? war.attackerId : war.defenderId;
}

export function realmName(world: World, id: Id | null | undefined): string {
  if (id === null || id === undefined) return 'Unknown';
  const r = world.realms.get(id);
  return r && r.name ? r.name : 'a nameless realm';
}

export function fullName(m: Mil, id: Id): string {
  const r = m.world.realms.get(id);
  let n: unknown;
  try {
    n = m.ctx.api.politics.fullName(id);
  } catch {
    n = undefined;
  }
  return typeof n === 'string' && n ? n : r?.name || 'a nameless realm';
}

/** "Avaria" -> "Avarian", "Zulhai" -> "Zulhai". */
export function adj(name: string): string {
  if (!name) return 'Nameless';
  return /a$/i.test(name) ? name + 'n' : name;
}

const ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];
export const ordinal = (n: number): string => ORD[n - 1] ?? `${n}th`;

export function armyPower(a: Army): number {
  return a.soldiers * a.quality * agePower(ax(a).tech) * (0.5 + a.morale / 200);
}

// ---- spatial hash ----

export function buildHash(m: Mil): void {
  const world = m.world;
  m.list.length = 0;
  m.head.fill(-1);
  if (m.nxt.length < world.armies.size) m.nxt = new Int32Array(world.armies.size * 2);
  for (const a of world.armies.values()) {
    const i = m.list.length;
    m.list.push(a);
    const c = cellOf(m, a.px, a.py);
    m.nxt[i] = m.head[c];
    m.head[c] = i;
  }
}

function cellOf(m: Mil, x: number, y: number): number {
  const cx = Math.min(m.cellsX - 1, Math.max(0, (x / CELL) | 0));
  const cy = Math.min(m.cellsY - 1, Math.max(0, (y / CELL) | 0));
  return cy * m.cellsX + cx;
}

/** Fill `out` with live armies near (x,y) within r tiles (by current positions). Excludes nothing. */
export function nearbyArmies(m: Mil, x: number, y: number, r: number, out: Army[]): Army[] {
  out.length = 0;
  const reach = r + 0.5; // positions moved since the hash was built
  const x0 = Math.max(0, Math.floor((x - reach) / CELL));
  const x1 = Math.min(m.cellsX - 1, Math.floor((x + reach) / CELL));
  const y0 = Math.max(0, Math.floor((y - reach) / CELL));
  const y1 = Math.min(m.cellsY - 1, Math.floor((y + reach) / CELL));
  const r2 = r * r;
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      for (let i = m.head[cy * m.cellsX + cx]; i >= 0; i = m.nxt[i]) {
        const a = m.list[i];
        if (m.world.armies.get(a.id) !== a) continue;
        const dx = a.px - x;
        const dy = a.py - y;
        if (dx * dx + dy * dy <= r2) out.push(a);
      }
    }
  }
  return out;
}

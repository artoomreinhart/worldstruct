// Shared plumbing for the powers module: environment, target resolution, modifiers, height editing.

import type { Apis, Ctx, PowerDef, PowerResult, PowerUse } from '../core/api';
import { MAX_HEIGHT } from '../core/constants';
import { inBounds, markDirtyRect } from '../core/grid';
import type { Rng } from '../core/rng';
import type { Character, EffectKind, Id, Realm, Settlement, World } from '../core/types';
import { clamp, dominant, isAlive, isRealmAlive } from '../core/util';

/** Transient per-stroke UI state (the one allowed exception to "state lives in world"). */
export interface Stroke {
  powerId: string;
  /** Fractional height accumulators per tile index. */
  acc: Map<number, number>;
  chronicled: boolean;
  /** 0 on the first step of a stroke, then 1, 2, ... */
  steps: number;
  targetHeight: number;
}

export interface Env {
  ctx: Ctx;
  world: World;
  api: Apis;
  rng: Rng;
  stroke: Stroke;
}

export interface Impl {
  def: PowerDef;
  /** Counts toward world.divine.miracles / wraths when the use succeeds. */
  karma?: 'miracle' | 'wrath';
  /** Optional variable cost (defaults to def.cost). */
  cost?(env: Env, use: PowerUse): number;
  run(env: Env, use: PowerUse): PowerResult;
}

export const MAX_SLOPE = 7;

export const ok = (message?: string): PowerResult => (message ? { ok: true, message } : { ok: true });
export const fail = (message: string): PowerResult => ({ ok: false, message });

export function def(
  id: string,
  name: string,
  category: PowerDef['category'],
  icon: string,
  desc: string,
  cost: number,
  target: PowerDef['target'],
  radius = 1,
  minRadius = radius,
  maxRadius = radius,
): PowerDef {
  return { id, name, category, icon, desc, cost, target, radius, minRadius, maxRadius };
}

/** True on the first step of a stroke and then every `every` steps: used to throttle effects. */
export const pulse = (env: Env, every = 6): boolean => env.stroke.steps % every === 0;

export function effect(env: Env, kind: EffectKind, x: number, y: number, radius?: number): void {
  env.ctx.events.emit('effect', { kind, x, y, radius });
}

/** Smooth 0..1 brush falloff from the centre to the rim. */
export function falloff(d: number, r: number): number {
  const t = clamp(1 - d / (r + 0.75), 0, 1);
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Target resolution (all null-checked: ids dangle)
// ---------------------------------------------------------------------------

export function settlementFor(env: Env, use: PowerUse): Settlement | null {
  const { world, api } = env;
  if (use.ref?.type === 'settlement') return world.settlements.get(use.ref.id) ?? null;
  if (use.ref?.type === 'realm') {
    const r = world.realms.get(use.ref.id);
    if (!r) return null;
    return world.settlements.get(r.capitalId) ?? world.settlements.get(r.settlementIds[0]) ?? null;
  }
  if (use.ref?.type === 'character') {
    const c = world.characters.get(use.ref.id);
    const rid = c ? (c.rulerOf ?? c.realmId) : null;
    const r = rid !== null && rid !== undefined ? world.realms.get(rid) : undefined;
    if (r) return world.settlements.get(r.capitalId) ?? null;
    return null;
  }
  if (!inBounds(world, use.x, use.y)) return null;
  return api.society.settlementAt(use.x, use.y) ?? api.society.nearestSettlement(use.x, use.y, 2) ?? null;
}

export function realmFor(env: Env, use: PowerUse): Realm | null {
  const { world } = env;
  if (use.ref?.type === 'realm') {
    const r = world.realms.get(use.ref.id);
    return isRealmAlive(r) ? r : null;
  }
  if (use.ref?.type === 'character') {
    const c = world.characters.get(use.ref.id);
    const rid = c ? (c.rulerOf ?? c.realmId) : null;
    const r = rid !== null && rid !== undefined ? world.realms.get(rid) : undefined;
    return isRealmAlive(r) ? r : null;
  }
  const s = settlementFor(env, use);
  if (!s) return null;
  const r = world.realms.get(s.realmId);
  return isRealmAlive(r) ? r : null;
}

export function characterFor(env: Env, use: PowerUse): Character | null {
  const { world } = env;
  if (use.ref?.type === 'character') {
    const c = world.characters.get(use.ref.id);
    return isAlive(c) ? c : null;
  }
  const r = realmFor(env, use);
  if (!r || r.rulerId === null) return null;
  const c = world.characters.get(r.rulerId);
  return isAlive(c) ? c : null;
}

export function realmName(env: Env, r: Realm): string {
  return env.api.politics.fullName(r.id) || r.name;
}

export function settlementsNear(env: Env, x: number, y: number, radius: number): Settlement[] {
  const out: Settlement[] = [];
  const r2 = radius * radius;
  for (const s of env.world.settlements.values()) {
    const dx = s.x - x;
    const dy = s.y - y;
    if (dx * dx + dy * dy <= r2) out.push(s);
  }
  return out;
}

export function cultureName(env: Env, id: Id): string {
  return env.world.cultures.get(id)?.name ?? 'new';
}

/** Adjust divine favour of the dominant faith of each settlement (deduplicated). */
export function favorOfSettlements(env: Env, list: Settlement[], delta: number): void {
  const seen = new Set<Id>();
  for (const s of list) {
    const rid = dominant(s.religions);
    if (rid >= 0) seen.add(rid);
  }
  favorOfReligions(env, seen, delta);
}

export function favorOfReligions(env: Env, ids: Iterable<Id>, delta: number): void {
  const seen = new Set<Id>(ids);
  for (const rid of seen) {
    if (rid < 0 || !env.world.religions.has(rid)) continue;
    env.api.religion.addDivineFavor(rid, delta);
  }
}

export function armiesNear(env: Env, x: number, y: number, radius: number): { id: Id; soldiers: number; d: number }[] {
  const out: { id: Id; soldiers: number; d: number }[] = [];
  for (const a of env.world.armies.values()) {
    const d = Math.hypot(a.x - x, a.y - y);
    if (d <= radius) out.push({ id: a.id, soldiers: a.soldiers, d });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Height editing with slope relaxation
// ---------------------------------------------------------------------------

export class HeightEdit {
  x0 = Infinity;
  y0 = Infinity;
  x1 = -Infinity;
  y1 = -Infinity;
  private stack: number[] = [];

  constructor(private env: Env) {}

  get touched(): boolean {
    return this.x0 !== Infinity;
  }

  touchTile(x: number, y: number): void {
    if (x < this.x0) this.x0 = x;
    if (y < this.y0) this.y0 = y;
    if (x > this.x1) this.x1 = x;
    if (y > this.y1) this.y1 = y;
  }

  /** Set a tile height (clamped, rounded). Returns true when it changed. */
  set(i: number, h: number): boolean {
    const w = this.env.world;
    const nh = clamp(Math.round(h), 0, MAX_HEIGHT);
    if (w.height[i] === nh) return false;
    w.height[i] = nh;
    this.touchTile(i % w.width, (i / w.width) | 0);
    this.stack.push(i);
    return true;
  }

  /** Pull neighbours of every edited tile so no two neighbours differ by more than MAX_SLOPE. */
  relax(): void {
    const w = this.env.world;
    const W = w.width;
    const H = w.height_;
    let guard = 60000;
    while (this.stack.length && guard-- > 0) {
      const i = this.stack.pop()!;
      const x = i % W;
      const y = (i / W) | 0;
      const h = w.height[i];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          const nh = w.height[ni];
          if (nh > h + MAX_SLOPE) this.set(ni, h + MAX_SLOPE);
          else if (nh < h - MAX_SLOPE) this.set(ni, h - MAX_SLOPE);
        }
      }
    }
    this.stack.length = 0;
  }

  /** Relax, then tell worldgen to reclassify the touched rectangle and mark chunks dirty. */
  commit(): boolean {
    if (!this.touched) return false;
    this.relax();
    const w = this.env.world;
    const x0 = Math.max(0, this.x0 - 1);
    const y0 = Math.max(0, this.y0 - 1);
    const x1 = Math.min(w.width - 1, this.x1 + 1);
    const y1 = Math.min(w.height_ - 1, this.y1 + 1);
    this.env.api.worldgen.reclassify(x0, y0, x1, y1);
    markDirtyRect(w, x0, y0, x1, y1);
    return true;
  }

  /** Mark the touched rectangle dirty again after post-reclassify tile edits. */
  dirty(): void {
    if (!this.touched) return;
    const w = this.env.world;
    markDirtyRect(w, Math.max(0, this.x0 - 1), Math.max(0, this.y0 - 1), Math.min(w.width - 1, this.x1 + 1), Math.min(w.height_ - 1, this.y1 + 1));
  }
}

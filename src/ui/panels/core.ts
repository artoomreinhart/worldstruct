// Shared plumbing for the panels: safe API calls, the Env wrapper around the shell, small formatters.

import type { Apis, Ctx } from '../../core/api';
import { DAYS_PER_YEAR } from '../../core/constants';
import type { EntityRef, World } from '../../core/types';
import { yearOf } from '../../core/util';
import type { Selection, UiShell } from '../contract';

export function safe<T>(fn: () => T, fallback: T): T {
  try {
    const v = fn();
    return v === undefined || v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

export class Env {
  /** Set by the inspector: re-render the visible inspector now (after local UI state changes). */
  rerender: () => void = () => {};
  constructor(public shell: UiShell) {}
  get ctx(): Ctx {
    return this.shell.ctx;
  }
  get world(): World {
    return this.ctx.world;
  }
  get api(): Apis {
    return this.ctx.api;
  }
  select(ref: EntityRef, focus = true): void {
    this.shell.select({ type: 'entity', ref }, { focus });
  }
  selectSel(sel: Selection, focus = false): void {
    this.shell.select(sel, { focus });
  }
  get tick(): number {
    return this.world.tick;
  }
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const pct = (v: number): string => `${Math.round(v * 100)}%`;
export const num = (v: number, d = 0): string => (Number.isFinite(v) ? v.toFixed(d) : '-');
export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const nice = (s: string): string => cap(s.replace(/_/g, ' '));

export function fmtYear(tick: number): string {
  return `Year ${yearOf(tick)}`;
}

/** "3y 4m" / "5 months" / "12 days" for a tick span. */
export function fmtSpan(ticks: number): string {
  if (!Number.isFinite(ticks)) return 'permanent';
  ticks = Math.max(0, ticks);
  const y = Math.floor(ticks / DAYS_PER_YEAR);
  const m = Math.floor((ticks % DAYS_PER_YEAR) / 30);
  if (y > 0) return m > 0 ? `${y}y ${m}m` : `${y}y`;
  if (m > 0) return `${m} month${m > 1 ? 's' : ''}`;
  return `${Math.floor(ticks)} days`;
}

/** Years between ticks, rounded. */
export const yearsBetween = (a: number, b: number): number => Math.floor((b - a) / DAYS_PER_YEAR);

export function signed(v: number, d = 0): string {
  const s = v.toFixed(d);
  return v > 0 ? `+${s}` : s;
}

export function toneClass(v: number, good = 0): string {
  return v > good ? 'ws-good' : v < good ? 'ws-bad' : '';
}

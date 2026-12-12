// Pure helpers about tactical battles shared by the shell (tray, watch mode) and the panels (inspector).
// Everything here null-checks: battles are deleted a few days after they end.

import { UNIT_NAMES } from '../core/constants';
import type { Battle, BattlePhase, Id, Regiment, RegimentKind, RegimentState, World } from '../core/types';

export const KIND_ORDER: RegimentKind[] = ['guard', 'spearmen', 'infantry', 'archers', 'skirmishers', 'cavalry', 'horse_archers'];
export const KIND_NAME: Record<RegimentKind, string> = {
  infantry: 'Infantry',
  spearmen: 'Spearmen',
  archers: 'Archers',
  skirmishers: 'Skirmishers',
  cavalry: 'Cavalry',
  horse_archers: 'Horse archers',
  guard: 'Household guard',
};
/** Role name for a regiment, using what that role fields in the regiment's tech age. */
export const regimentKindName = (r: Pick<Regiment, 'kind' | 'age'>): string =>
  r.age ? (UNIT_NAMES[r.kind][r.age] ?? KIND_NAME[r.kind]) : (KIND_NAME[r.kind] ?? r.kind);
export const STATE_LABEL: Record<RegimentState, string> = {
  deploying: 'forming',
  advancing: 'marching',
  holding: 'holding',
  shooting: 'shooting',
  charging: 'charging',
  melee: 'melee',
  routing: 'routing',
  pursuing: 'pursuing',
  gone: 'gone',
};

export function activeBattles(w: World, view?: (id: Id) => Battle | undefined): Battle[] {
  const out: Battle[] = [];
  for (const raw of w.battles.values()) {
    const b = view?.(raw.id) ?? raw;
    if (b.endTick === null && b.winner === null) out.push(b);
  }
  return out;
}

export function regimentsOf(b: Battle, side: 0 | 1): Regiment[] {
  return (b.regiments ?? []).filter((r) => r.side === side);
}

export function sideMen(b: Battle, side: 0 | 1): number {
  let n = 0;
  for (const r of b.regiments ?? []) if (r.side === side && r.state !== 'gone') n += Math.max(0, r.men);
  return n;
}

export function sideStart(b: Battle, side: 0 | 1): number {
  const s = b.sides?.[side]?.startMen ?? 0;
  if (s > 0) return s;
  let n = 0;
  for (const r of b.regiments ?? []) if (r.side === side) n += r.startMen;
  return n;
}

export function totalMen(b: Battle): number {
  return sideMen(b, 0) + sideMen(b, 1);
}

/** A formation can leave the field with survivors. They no longer fight, but they
 * return to their army and must not count towards casualties or the result grade. */
export function sideWithdrawn(b: Battle, side: 0 | 1): number {
  let count = 0;
  for (const r of b.regiments) if (r.side === side && r.state === 'gone') count += Math.max(0, r.men);
  return count;
}

export function sideLosses(b: Battle, side: 0 | 1): number {
  const reported = b.sides[side].losses ?? 0;
  const start = sideStart(b, side);
  const remaining = sideMen(b, side) + sideWithdrawn(b, side);
  return Math.min(start, Math.max(0, reported, start - remaining));
}

/** Men-weighted average morale of the regiments still on the field (0 if none). */
export function sideMorale(b: Battle, side: 0 | 1): number {
  let m = 0;
  let n = 0;
  for (const r of b.regiments ?? []) {
    if (r.side !== side || r.state === 'gone' || r.men <= 0) continue;
    m += r.morale * r.men;
    n += r.men;
  }
  return n > 0 ? m / n : 0;
}

export function phaseCaption(b: Battle, winnerName?: string): string {
  const p: BattlePhase = b.phase;
  switch (p) {
    case 'deploy':
      return 'The armies deploy';
    case 'skirmish':
      return 'The opening exchange of missile fire';
    case 'clash':
      return 'The lines clash';
    case 'rout':
      return 'A rout!';
    case 'over':
      return winnerName ? `${winnerName} carries the field` : 'The battle is over';
  }
  return '';
}

export const PHASE_SHORT: Record<BattlePhase, string> = {
  deploy: 'deploying',
  skirmish: 'skirmish',
  clash: 'clash',
  rout: 'rout',
  over: 'over',
};

export type Grade = 'Decisive victory' | 'Victory' | 'Pyrrhic victory' | 'Draw';

/** Grade a finished battle from the loss ratios. `winner` null = draw. */
export function gradeBattle(winner: 0 | 1 | null, lossRatio: [number, number]): Grade {
  if (winner === null) return 'Draw';
  const wl = lossRatio[winner];
  const ll = lossRatio[winner === 0 ? 1 : 0];
  if (ll >= 0.4 && wl <= ll * 0.5) return 'Decisive victory';
  if (wl >= 0.45 || (ll > 0 && wl >= ll * 0.85)) return 'Pyrrhic victory';
  return 'Victory';
}

// ---- snapshots: a battle disappears a few days after it ends; keep what the tombstone / result needs ----
export interface BattleSnap {
  id: Id;
  name: string;
  warId: Id | null;
  kind: 'field' | 'assault';
  settlementId: Id | null;
  x: number;
  y: number;
  realmIds: [Id, Id];
  leaderIds: [Id | null, Id | null];
  startTick: number;
  endTick: number | null;
  winner: 0 | 1 | null;
  startMen: [number, number];
  losses: [number, number];
}

const snaps = new WeakMap<World, Map<Id, BattleSnap>>();

export function snapOf(b: Battle): BattleSnap {
  return {
    id: b.id,
    name: b.name,
    warId: b.warId,
    kind: b.kind,
    settlementId: b.settlementId,
    x: b.x,
    y: b.y,
    realmIds: [b.sides[0].realmId, b.sides[1].realmId],
    leaderIds: [b.sides[0].leaderId, b.sides[1].leaderId],
    startTick: b.startTick,
    endTick: b.endTick,
    winner: b.winner,
    startMen: [sideStart(b, 0), sideStart(b, 1)],
    losses: [sideLosses(b, 0), sideLosses(b, 1)],
  };
}

/** Remember a battle (call whenever one is seen). */
export function remember(w: World, b: Battle): BattleSnap {
  let m = snaps.get(w);
  if (!m) snaps.set(w, (m = new Map()));
  const s = snapOf(b);
  m.set(b.id, s);
  if (m.size > 200) m.delete(m.keys().next().value as Id);
  return s;
}

export function recall(w: World, id: Id): BattleSnap | null {
  return snaps.get(w)?.get(id) ?? null;
}

/** Remember every battle currently in the world (cheap; called from slow refreshes). */
export function rememberAll(w: World): void {
  for (const b of w.battles.values()) {
    try {
      remember(w, b);
    } catch {
      /* malformed battle: ignore */
    }
  }
}

export function leaderFallen(w: World, leaderId: Id | null, startTick: number): boolean {
  if (leaderId === null) return false;
  const c = w.characters.get(leaderId);
  return !!c && c.deathTick !== null && c.deathTick >= startTick;
}

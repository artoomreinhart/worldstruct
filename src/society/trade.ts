// Trade links, roads and visible caravans / ships.

import { Structure } from '../core/constants';
import { findPath, markDirtyIndex } from '../core/grid';
import { dominant } from '../core/util';
import type { Id, Settlement } from '../core/types';
import { tradeReachBonus } from './eras';
import { settlementKey, type Soc } from './state';
import { countUnits, MAX_CARAVANS, spawnUnit } from './units';

const LAND_RANGE = 14;
const SEA_RANGE = 28;
const MAX_LINKS = 5;
const MAX_LINKS_HARD = 8;

const hasDock = (s: Settlement): boolean => s.buildings[Structure.Dock] > 0;

function linkOk(S: Soc, s: Settlement, o: Settlement): boolean {
  if (s.occupiedBy !== null || o.occupiedBy !== null) return false;
  const d = Math.hypot(s.x - o.x, s.y - o.y);
  if (d > LAND_RANGE) {
    // railways and engines are only any use when both ends have them
    const bonus = tradeReachBonus(Math.min(eraOf(S, s), eraOf(S, o)));
    if (d > LAND_RANGE + bonus && !(d <= SEA_RANGE + 2 * bonus && hasDock(s) && hasDock(o))) return false;
  }
  if (o.realmId !== s.realmId && S.ctx.api.military.areAtWar(s.realmId, o.realmId)) return false;
  return true;
}

function unlink(s: Settlement, o: Settlement): void {
  let k = s.tradeLinks.indexOf(o.id);
  if (k >= 0) s.tradeLinks.splice(k, 1);
  k = o.tradeLinks.indexOf(s.id);
  if (k >= 0) o.tradeLinks.splice(k, 1);
}

function eraOf(S: Soc, s: Settlement): number {
  return S.world.cultures.get(dominant(s.cultures))?.era ?? 0;
}

/** Re-evaluate one settlement's trade links; queue road work for good land links. */
export function refreshLinks(S: Soc, s: Settlement): void {
  const w = S.world;
  for (const oid of s.tradeLinks.slice()) {
    const o = w.settlements.get(oid);
    if (!o) {
      s.tradeLinks.splice(s.tradeLinks.indexOf(oid), 1);
      continue;
    }
    if (!linkOk(S, s, o)) unlink(s, o);
  }
  if (s.tradeLinks.length < MAX_LINKS) {
    const cands = S.nearSettlements(s.x, s.y, SEA_RANGE + 2 * tradeReachBonus(eraOf(S, s)))
      .filter((o) => o !== s && !s.tradeLinks.includes(o.id) && o.tradeLinks.length < MAX_LINKS_HARD && linkOk(S, s, o))
      .map((o) => ({ o, sc: Math.sqrt(o.pop) / (2 + Math.hypot(o.x - s.x, o.y - s.y)) }))
      .sort((a, b) => b.sc - a.sc);
    for (const { o } of cands) {
      if (s.tradeLinks.length >= MAX_LINKS) break;
      s.tradeLinks.push(o.id);
      o.tradeLinks.push(s.id);
    }
  }
  // roads along land links
  const q = S.ext.roadQueue;
  if (q.length > 40) return;
  for (const oid of s.tradeLinks) {
    const o = w.settlements.get(oid);
    if (!o) continue;
    const d = Math.hypot(s.x - o.x, s.y - o.y);
    if (d > 12 || (o.realmId !== s.realmId && d > 9)) continue;
    const paved = s.tier >= 2 && o.tier >= 2 && Math.min(eraOf(S, s), eraOf(S, o)) >= 3;
    const level = paved ? 2 : 1;
    const key = settlementKey(s.id, o.id);
    if ((S.ext.roadDone[key] ?? 0) >= level) continue;
    if (q.some((j) => settlementKey(j.a, j.b) === key)) continue;
    q.push({ a: s.id, b: o.id, level });
  }
}

/** Lay at most one queued road per call. */
export function processRoadJob(S: Soc): void {
  const q = S.ext.roadQueue;
  if (q.length === 0 || S.world.tick % 3 !== 0) return;
  const w = S.world;
  const job = q.shift()!;
  const a = w.settlements.get(job.a);
  const b = w.settlements.get(job.b);
  if (!a || !b) return;
  const key = settlementKey(a.id, b.id);
  S.ext.roadDone[key] = job.level; // even if no path, don't retry endlessly
  const path = findPath(w, a.x, a.y, b.x, b.y, { mode: 'land', maxNodes: 1500 });
  if (!path) return;
  const lay = (i: number): void => {
    if (w.road[i] < job.level) {
      w.road[i] = job.level;
      markDirtyIndex(w, i);
    }
  };
  lay(a.y * w.width + a.x);
  for (const i of path) lay(i);
}

/** Monthly trade income for a settlement from its links (before modifiers). */
export function tradeIncome(S: Soc, s: Settlement): number {
  let inc = 0;
  let n = 0;
  for (const oid of s.tradeLinks) {
    const o = S.world.settlements.get(oid);
    if (!o) continue;
    inc += 0.1 + 0.02 * Math.sqrt(o.pop);
    if (++n >= 6) break;
  }
  return inc;
}

/** Possibly send a visible caravan (or ship) along one of the settlement's links. */
export function maybeCaravan(S: Soc, s: Settlement): void {
  const { world: w, ctx } = S;
  const { rng } = ctx;
  if (s.tradeLinks.length === 0 || s.pop < 120 || !rng.chance(0.06)) return;
  if (countUnits(S, 'caravan') + countUnits(S, 'ship') >= MAX_CARAVANS) return;
  const oid = rng.pick(s.tradeLinks);
  const o = w.settlements.get(oid);
  if (!o) return;
  const d = Math.hypot(s.x - o.x, s.y - o.y);
  const count = Math.max(3, Math.round(s.pop * 0.01));
  const base = {
    realmId: s.realmId as Id | null,
    cultureId: dominant(s.cultures),
    religionId: dominant(s.religions),
    count,
    from: s.id,
    to: o.id,
  };
  if (d <= LAND_RANGE) {
    const path = findPath(w, s.x, s.y, o.x, o.y, { mode: 'land', maxNodes: 2500 });
    if (path && path.length > 1) {
      spawnUnit(S, {
        ...base,
        kind: 'caravan',
        x: s.x,
        y: s.y,
        path: path.slice(),
        target: o.y * w.width + o.x,
        ext: { route: path.slice(), startIdx: s.y * w.width + s.x },
      });
      return;
    }
  }
  if (hasDock(s) && hasDock(o)) {
    const from = dockTile(S, s);
    const to = dockTile(S, o);
    if (from < 0 || to < 0) return;
    const fx = from % w.width;
    const fy = (from / w.width) | 0;
    const tx = to % w.width;
    const ty = (to / w.width) | 0;
    const path = findPath(w, fx, fy, tx, ty, { mode: 'water', near: 1.5, maxNodes: 4000 });
    if (path && path.length > 1) {
      spawnUnit(S, {
        ...base,
        kind: 'ship',
        x: fx,
        y: fy,
        path: path.slice(),
        target: to,
        ext: { route: path.slice(), startIdx: from, mode: 'water' },
      });
    }
  }
}

function dockTile(S: Soc, s: Settlement): number {
  const w = S.world;
  for (const i of s.tiles) if (w.structure[i] === Structure.Dock) return i;
  return -1;
}

// Missionary and pilgrim units: spawning, walking, arrival effects.

import { advanceMover, dist, findPath, moverAt, setPath } from '../core/grid';
import type { Id, Religion, Settlement, Unit } from '../core/types';
import { clamp, dominant } from '../core/util';
import { convertSettlement, statsOf } from './ops';
import type { Rt } from './runtime';

export const MAX_MISSIONARIES = 25;
export const MAX_PILGRIMS = 15;
export const MISSION_RANGE = 45;
const UNIT_SPEED = 0.3;
const UNIT_LIFETIME = 900; // days before a stuck unit is dropped

function countKinds(rt: Rt): { missionary: number; pilgrim: number; targets: Set<string> } {
  const st = rt.state();
  const { world } = rt;
  const out = { missionary: 0, pilgrim: 0, targets: new Set<string>() };
  const live: Id[] = [];
  for (const id of st.unitIds) {
    const u = world.units.get(id);
    if (!u || u.ownerModule !== 'religion') continue;
    live.push(id);
    if (u.kind === 'missionary') {
      out.missionary++;
      out.targets.add(`${u.religionId}:${u.toSettlementId}`);
    } else if (u.kind === 'pilgrim') out.pilgrim++;
  }
  st.unitIds = live;
  return out;
}

function makeUnit(rt: Rt, kind: 'missionary' | 'pilgrim', r: Religion, from: Settlement, to: Settlement, path: number[]): Unit {
  const { world, ctx } = rt;
  const u: Unit = {
    ...moverAt(from.x, from.y),
    id: ctx.newId(),
    kind,
    ownerModule: 'religion',
    realmId: from.realmId,
    cultureId: dominant(from.cultures) >= 0 ? dominant(from.cultures) : null,
    religionId: r.id,
    count: kind === 'missionary' ? ctx.rng.int(1, 3) : ctx.rng.int(2, 8),
    fromSettlementId: from.id,
    toSettlementId: to.id,
    targetTile: to.y * world.width + to.x,
    variant: ctx.rng.int(0, 3),
    ext: { born: world.tick, phase: 'out' },
  };
  setPath(u, path);
  world.units.set(u.id, u);
  rt.state().unitIds.push(u.id);
  return u;
}

/** Monthly: dispatch new missionaries and pilgrims. */
export function spawnTravellers(rt: Rt): void {
  const { world, ctx } = rt;
  const rng = ctx.rng;
  const cnt = countKinds(rt);
  if (cnt.missionary < MAX_MISSIONARIES) {
    for (const r of rt.livingFaiths()) {
      if (cnt.missionary >= MAX_MISSIONARIES) break;
      if (!(r.organized || r.doctrines.proselytism >= 1)) continue;
      const st = statsOf(rt, r.id);
      if (st.followers < 100 || !st.sites.length) continue;
      const p = 0.05 * (0.5 + 0.5 * r.doctrines.proselytism + (r.organized ? 0.5 : 0));
      if (!rng.chance(p)) continue;
      // origin: a holy site or large settlement of the faith
      const holy = r.holySites.map((id) => world.settlements.get(id)).filter((s): s is Settlement => !!s && (s.religions[r.id] ?? 0) >= 0.35);
      const pool = holy.length && rng.chance(0.6) ? holy : st.sites.filter((s) => s.pop >= 150 && (s.religions[r.id] ?? 0) >= 0.5);
      if (!pool.length) continue;
      const origin = rng.weighted(pool, pool.map((s) => s.pop)) ?? pool[0];
      // target: nearby settlement not (yet) of this faith
      let best: Settlement | null = null;
      let bestScore = 0;
      for (const t of world.settlements.values()) {
        if (t.id === origin.id) continue;
        const share = t.religions[r.id] ?? 0;
        if (share >= 0.5) continue;
        const d = dist(origin.x, origin.y, t.x, t.y);
        if (d > MISSION_RANGE || d < 2) continue;
        if (cnt.targets.has(`${r.id}:${t.id}`)) continue;
        const score = (1 - share) * Math.sqrt(t.pop + 1) * (0.6 + rng.next() * 0.8) / (1 + d / 15);
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }
      if (!best) continue;
      const path = findPath(world, origin.x, origin.y, best.x, best.y, { maxNodes: 8000 });
      if (!path || !path.length) continue;
      makeUnit(rt, 'missionary', r, origin, best, path);
      cnt.missionary++;
      cnt.targets.add(`${r.id}:${best.id}`);
    }
  }
  if (cnt.pilgrim < MAX_PILGRIMS && rng.chance(0.3)) {
    const faiths = rt.livingFaiths().filter((r) => r.holySites.length > 0 && statsOf(rt, r.id).followers >= 200);
    if (faiths.length) {
      const r = rng.pick(faiths);
      const site = world.settlements.get(rng.pick(r.holySites));
      if (!site) return;
      const origins = statsOf(rt, r.id).sites.filter((s) => s.id !== site.id && (s.religions[r.id] ?? 0) >= 0.5 && dist(s.x, s.y, site.x, site.y) <= MISSION_RANGE);
      if (!origins.length) return;
      const from = rng.pick(origins);
      const path = findPath(world, from.x, from.y, site.x, site.y, { maxNodes: 8000 });
      if (!path || !path.length) return;
      makeUnit(rt, 'pilgrim', r, from, site, path);
    }
  }
}

function removeUnit(rt: Rt, u: Unit): void {
  rt.world.units.delete(u.id);
}

/** Daily: walk our units; handle arrivals. */
export function updateUnits(rt: Rt): void {
  const { world, ctx } = rt;
  const st = rt.state();
  if (!st.unitIds.length) return;
  let dropped = false;
  for (const id of st.unitIds) {
    const u = world.units.get(id);
    if (!u || u.ownerModule !== 'religion') {
      dropped = true;
      continue;
    }
    const r = u.religionId !== null ? world.religions.get(u.religionId) : undefined;
    const target = u.toSettlementId !== null ? world.settlements.get(u.toSettlementId) : undefined;
    if (!r || r.extinctTick !== null || !target || world.tick - (u.ext.born ?? 0) > UNIT_LIFETIME) {
      removeUnit(rt, u);
      dropped = true;
      continue;
    }
    if (!advanceMover(world, u, UNIT_SPEED)) continue;
    // arrived
    if (u.kind === 'missionary') {
      arriveMissionary(rt, u, r, target);
      removeUnit(rt, u);
      dropped = true;
    } else if (u.kind === 'pilgrim') {
      if (u.ext.phase === 'out') {
        r.fervor = clamp(r.fervor + 0.25, 0, 100);
        const home = u.fromSettlementId !== null ? world.settlements.get(u.fromSettlementId) : undefined;
        const back = home ? findPath(world, u.x, u.y, home.x, home.y, { maxNodes: 8000 }) : null;
        if (home && back && back.length) {
          u.ext.phase = 'back';
          u.toSettlementId = home.id;
          u.targetTile = home.y * world.width + home.x;
          setPath(u, back);
          continue;
        }
      }
      removeUnit(rt, u);
      dropped = true;
    } else {
      removeUnit(rt, u);
      dropped = true;
    }
  }
  if (dropped) st.unitIds = st.unitIds.filter((id) => world.units.get(id)?.ownerModule === 'religion');
  void ctx;
}

function arriveMissionary(rt: Rt, u: Unit, r: Religion, target: Settlement): void {
  const { world, ctx } = rt;
  const rng = ctx.rng;
  const dom = dominant(target.religions);
  const h = dom >= 0 && dom !== r.id ? rt.hostility(dom, r.id) : 0;
  const tol = world.realms.get(target.realmId)?.tolerance ?? 1;
  const martyrP = clamp(h * 0.7 * (1.4 - tol * 0.35) - 0.1, 0, 0.75);
  if (rng.chance(martyrP)) {
    r.fervor = clamp(r.fervor + 4, 0, 100);
    ctx.chronicle({
      category: 'religion',
      importance: 1,
      text: `A missionary of ${r.name} is put to death in ${target.name}.`,
      x: target.x,
      y: target.y,
      refs: [
        { type: 'settlement', id: target.id },
        { type: 'religion', id: r.id },
      ],
    });
    if (r.tenets.includes('martyrdom')) convertSettlement(rt, target.id, r.id, 0.02);
    return;
  }
  const power = Math.max(0.3, 1 + rt.modifier(r.id, 'conversionPower'));
  const frac = rng.range(0.03, 0.08) * power * (1 - h * 0.5) * (1 + 0.15 * u.count);
  convertSettlement(rt, target.id, r.id, frac);
}

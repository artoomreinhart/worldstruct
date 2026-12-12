// Opinions between characters, persistent relations (friend / rival / lover / nemesis) and their upkeep.

import type { Character, Id } from '../core/types';
import { clamp, modSum } from '../core/util';
import { ADULT_AGE, ageYears, getLiving, isParentOf, areSiblings, addOpinion, setKind } from './core';
import { courtOf, neighbours } from './court';
import type { M } from './state';
import { TRAITS } from './traits';

const KIND_BONUS = { none: 0, friend: 15, lover: 20, rival: -15, nemesis: -30 } as const;

export function opinion(m: M, aId: Id, bId: Id): number {
  if (aId === bId) return 0;
  const { world } = m;
  if (world.tick - m.opTick >= 5 || m.opCache.size > 6000) {
    m.opCache.clear();
    m.opTick = world.tick;
  }
  const key = aId * 67108864 + bId;
  const hit = m.opCache.get(key);
  if (hit !== undefined) return hit;
  const a = world.characters.get(aId);
  const b = world.characters.get(bId);
  if (!a || !b) return 0;
  const v = computeOpinion(m, a, b);
  m.opCache.set(key, v);
  return v;
}

function computeOpinion(m: M, a: Character, b: Character): number {
  const { world, ctx } = m;
  let t = 0;
  // universal admiration / disdain of b's traits
  for (const tb of b.traits) {
    const adm = TRAITS[tb]?.adm;
    if (!adm) continue;
    if (adm < 0 && a.traits.includes(tb)) continue; // fellow sinners do not judge
    t += adm;
  }
  // shared virtues and opposed natures
  for (const ta of a.traits) {
    const da = TRAITS[ta];
    if (!da || da.group !== 'personality') continue;
    if (b.traits.includes(ta)) t += 8;
    else for (const o of da.opposites) if (b.traits.includes(o)) t -= 8;
  }
  if (a.traits.includes('paranoid')) t -= 4;
  if (a.traits.includes('trusting')) t += 3;
  if (a.traits.includes('gregarious')) t += 3;
  t = clamp(t, -45, 45);

  let v = t;
  // kinship
  if (a.spouseIds.includes(b.id)) v += 25;
  if (isParentOf(b, a)) v += 25; // toward own parent
  if (isParentOf(a, b)) v += 35; // toward own child
  if (areSiblings(a, b)) v += (a.fatherId === b.fatherId && a.motherId === b.motherId) ? 15 : 8;
  if (a.dynastyId !== null && a.dynastyId === b.dynastyId) v += 8;

  // faith and culture
  if (a.religionId === b.religionId) v += 5;
  else {
    const h = ctx.api.religion.hostility(a.religionId, b.religionId);
    if (typeof h === 'number') v -= 30 * clamp(h, 0, 1);
  }
  if (a.cultureId === b.cultureId) v += 5;
  else {
    const acc = ctx.api.culture.acceptance(a.cultureId, b.cultureId);
    if (typeof acc === 'number') v += (clamp(acc, 0, 1) - 0.5) * 20;
  }

  const r = a.relations[b.id];
  if (r) v += r.opinion + KIND_BONUS[r.kind];
  v += modSum(a.mods, 'opinion', world.tick) + modSum(b.mods, 'opinionOf', world.tick);
  v += clamp(b.prestige / 150, 0, 8);
  return Math.round(clamp(v, -100, 100));
}

function countKind(c: Character, kind: string): number {
  let n = 0;
  for (const k in c.relations) if (c.relations[k].kind === kind) n++;
  return n;
}

/** Mutual relationship of a kind, with limits on how many of each a character keeps. */
export function bond(m: M, a: Character, b: Character, kind: 'friend' | 'rival' | 'lover' | 'nemesis', opinionDelta: number): boolean {
  const lim = kind === 'lover' || kind === 'nemesis' ? 1 : 2;
  const ra = a.relations[b.id];
  const rb = b.relations[a.id];
  if (ra?.kind !== kind && countKind(a, kind) >= lim) return false;
  if (rb?.kind !== kind && countKind(b, kind) >= lim) return false;
  setKind(m, a.id, b.id, kind);
  setKind(m, b.id, a.id, kind);
  addOpinion(m, a.id, b.id, opinionDelta);
  addOpinion(m, b.id, a.id, opinionDelta);
  return true;
}

/** Monthly upkeep: decay persistent opinions and let friendships / rivalries form in the court. */
export function relationStep(m: M, c: Character): void {
  const { world, rng } = m;
  // Sparse integer properties are expensive to enumerate every month. Membership changes only
  // when a new relation forms, an opinion decays away or a dead character is pruned.
  let ids = m.relationKeys.get(c);
  if (!ids) {
    ids = Object.keys(c.relations).map(Number);
    m.relationKeys.set(c, ids);
  }
  let keep = 0;
  for (const id of ids) {
    const r = c.relations[id];
    if (!r) continue;
    r.opinion *= 0.99;
    if (Math.abs(r.opinion) < 1) r.opinion = 0;
    const other = world.characters.get(id);
    if ((r.kind === 'none' && !r.opinion) || !other ||
        (other.deathTick !== null && r.kind !== 'nemesis' && world.tick - other.deathTick > 1800)) {
      delete c.relations[id];
    } else ids[keep++] = id;
  }
  ids.length = keep;
  if (c.realmId === null || ageYears(m, c) < ADULT_AGE || !rng.chance(0.02)) return;
  const court = courtOf(m, c.realmId);
  if (court.length < 2) return;
  const b = rng.pick(court);
  if (b.id === c.id || ageYears(m, b) < ADULT_AGE) return;
  const existing = c.relations[b.id]?.kind ?? 'none';
  const o = opinion(m, c.id, b.id);
  const o2 = opinion(m, b.id, c.id);
  if (existing === 'none') {
    if (o >= 30 && o2 >= 20) {
      if (bond(m, c, b, 'friend', 10)) {
        m.api.addBio(c.id, `Becomes close friends with ${b.name}.`);
        m.api.addBio(b.id, `Becomes close friends with ${c.name}.`);
      }
    } else if (o <= -30 && o2 <= -15) {
      if (bond(m, c, b, 'rival', -10)) {
        m.api.addBio(c.id, `Falls into rivalry with ${b.name}.`);
        m.api.addBio(b.id, `Falls into rivalry with ${c.name}.`);
      }
    }
  } else if (existing === 'rival' && o <= -75) {
    if (bond(m, c, b, 'nemesis', -15)) m.api.addBio(c.id, `Swears undying enmity against ${b.name}.`);
  }
}

/** Yearly: rulers of neighbouring realms become friends or rivals. */
export function neighbourRulerBonds(m: M, c: Character): void {
  if (c.rulerOf === null || !m.rng.chance(0.25)) return;
  const ns = neighbours(m, c.rulerOf);
  if (!ns.length) return;
  const nr = m.world.realms.get(m.rng.pick(ns));
  const other = nr && nr.destroyedTick === null ? getLiving(m, nr.rulerId) : undefined;
  if (!other || other.id === c.id) return;
  const o = opinion(m, c.id, other.id);
  const o2 = opinion(m, other.id, c.id);
  const existing = c.relations[other.id]?.kind ?? 'none';
  if (existing !== 'none') return;
  if (o >= 25 && o2 >= 15) {
    if (bond(m, c, other, 'friend', 12)) m.api.addBio(c.id, `Forms a bond of friendship with ${other.name}.`);
  } else if (o <= -25 && o2 <= -15) {
    if (bond(m, c, other, 'rival', -12)) m.api.addBio(c.id, `Becomes a bitter rival of ${other.name}.`);
  }
}

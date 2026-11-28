// Relation records, opinions, alliances and claims.

import { clamp, years } from '../core/util';
import type { Id, RealmRelation } from '../core/types';
import { acceptance, hostility, num, realmOf, strengthOf, TUNE, type PCtx } from './base';

export function defaultRelation(): RealmRelation {
  return {
    opinion: 0,
    alliance: false,
    truceUntil: 0,
    tradePact: false,
    paysTributeTo: false,
    rivalry: false,
    marriageTies: 0,
    lastWarTick: -1,
  };
}

/** Relation record of a toward b, created on demand (a detached default if `a` does not exist). */
export function relation(p: PCtx, aId: Id, bId: Id): RealmRelation {
  const a = p.world.realms.get(aId);
  if (!a) return defaultRelation();
  let r = a.relations[bId];
  if (!r) {
    r = defaultRelation();
    a.relations[bId] = r;
  }
  return r;
}

export function addOpinion(p: PCtx, aId: Id, bId: Id, delta: number): void {
  if (aId === bId || !p.world.realms.has(aId) || !p.world.realms.has(bId)) return;
  const x = relation(p, aId, bId);
  const y = relation(p, bId, aId);
  x.opinion = clamp(x.opinion + delta, -100, 100);
  y.opinion = clamp(y.opinion + delta, -100, 100);
}

export function setAlliance(p: PCtx, aId: Id, bId: Id, allied: boolean): void {
  if (aId === bId || !p.world.realms.has(aId) || !p.world.realms.has(bId)) return;
  const x = relation(p, aId, bId);
  const y = relation(p, bId, aId);
  x.alliance = allied;
  y.alliance = allied;
  if (allied) {
    x.rivalry = false;
    y.rivalry = false;
  }
}

/** Independent realms that would join `realmId` if it were attacked. */
export function alliesOf(p: PCtx, realmId: Id): Id[] {
  const r = p.world.realms.get(realmId);
  if (!r) return [];
  const out: Id[] = [];
  for (const k in r.relations) {
    if (!r.relations[k].alliance) continue;
    const o = realmOf(p, +k);
    if (!o || o.liegeId !== null) continue;
    const back = o.relations[realmId];
    if (back && !back.alliance) continue;
    out.push(o.id);
  }
  return out;
}

export function addClaim(p: PCtx, realmId: Id, settlementId: Id): void {
  const r = realmOf(p, realmId);
  const s = p.world.settlements.get(settlementId);
  if (!r || !s || s.realmId === realmId || r.claims.includes(settlementId)) return;
  r.claims.push(settlementId);
  if (r.claims.length > TUNE.maxClaims) r.claims.shift();
}

/** Overall opinion of realm a toward realm b, -100..100. */
export function opinion(p: PCtx, aId: Id, bId: Id): number {
  const a = p.world.realms.get(aId);
  const b = p.world.realms.get(bId);
  if (!a || !b || aId === bId) return 0;
  const rel = a.relations[bId] ?? defaultRelation();
  let o = rel.opinion;
  const ca = a.rulerId !== null ? p.world.characters.get(a.rulerId) : undefined;
  const cb = b.rulerId !== null ? p.world.characters.get(b.rulerId) : undefined;
  if (ca && cb) o += num(p.ctx.api.characters.opinion(ca.id, cb.id)) * 0.35;
  if (a.religionId === b.religionId) o += 8;
  else o -= hostility(p, a.religionId, b.religionId) * 30;
  o += (acceptance(p, a.cultureId, b.cultureId) - 0.5) * 24;
  if (rel.alliance) o += 25;
  if (rel.tradePact) o += 8;
  o += Math.min(3, rel.marriageTies) * 6;
  if (rel.rivalry) o -= 25;
  if (rel.paysTributeTo) o -= 6;
  if (b.relations[aId]?.paysTributeTo) o += 4;
  if (rel.lastWarTick >= 0) {
    const yrs = (p.world.tick - rel.lastWarTick) / years(1);
    o -= Math.max(0, 1 - yrs / 25) * 30;
  }
  if (a.destroyedTick === null && b.destroyedTick === null) {
    const sa = Math.max(1, strengthOf(p, aId));
    const ratio = strengthOf(p, bId) / sa;
    if (ratio > 2.5) o -= Math.min(12, (ratio - 2.5) * 4);
  }
  return Math.round(clamp(o, -100, 100));
}

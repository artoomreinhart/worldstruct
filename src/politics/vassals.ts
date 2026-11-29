// Internal politics: demesne limits and vassal grants, factions, revolts, collapse.

import { dist } from '../core/grid';
import { clamp, dominant, isAlive, years, ageOf, shareOf } from '../core/util';
import type { Character, Faction, Id, Realm, Settlement } from '../core/types';
import {
  acceptance,
  charOf,
  chron,
  domCulture,
  domFaith,
  hostility,
  liveRealms,
  modernityOf,
  num,
  personalityOf,
  realmOf,
  strengthOf,
  TUNE,
  warsOf,
  type PCtx,
} from './base';
import { realmFullName } from './info';
import {
  clusterSettlements,
  createRealm,
  destroyRealmInternal,
  fragment,
  setLiege,
  transferSettlement,
} from './realms';
import { addOpinion, relation } from './diplomacy';
import { disaffection, overextension } from './strain';

// ---------------------------------------------------------------------------------------------
// Demesne
// ---------------------------------------------------------------------------------------------

export function demesneLimit(p: PCtx, r: Realm): number {
  const ruler = charOf(p, r.rulerId);
  const era = p.world.cultures.get(r.cultureId)?.era ?? 0;
  const stew = ruler ? ruler.skills.stewardship : 0;
  // modern civil services let a crown run more of its land directly
  const bureaucracy = Math.ceil(Math.max(0, era - 5) / 2);
  return Math.min(8, 3 + Math.floor(stew / 8) + Math.floor(r.centralization / 2) + (era >= 3 ? 1 : 0)) + bureaucracy;
}

function pickGrantee(p: PCtx, r: Realm): Character | undefined {
  let best: Character | undefined;
  let bs = -Infinity;
  for (const c of p.world.characters.values()) {
    if (c.realmId !== r.id || !isAlive(c) || c.rulerOf !== null || c.id === r.rulerId) continue;
    if (ageOf(p.world, c) < 18) continue;
    let sc = p.rng.range(0, 3) + c.skills.stewardship / 4 + c.skills.martial / 6;
    const ruler = charOf(p, r.rulerId);
    if (ruler && ruler.dynastyId !== null && c.dynastyId === ruler.dynastyId) sc += 4;
    if (sc > bs) {
      bs = sc;
      best = c;
    }
  }
  return best;
}

export function yearlyDemesne(p: PCtx, r: Realm): void {
  if (r.landless || r.ext.rebel || r.government === 'nomadic') return;
  const limit = demesneLimit(p, r);
  const n = r.settlementIds.length;
  if (n <= limit || r.vassalIds.length >= 6) return;
  const cap = p.world.settlements.get(r.capitalId);
  if (!cap) return;
  const rest: Settlement[] = [];
  for (const sid of r.settlementIds) {
    const s = p.world.settlements.get(sid);
    if (s && s.id !== cap.id && s.occupiedBy === null) rest.push(s);
  }
  if (!rest.length) return;
  rest.sort((a, b) => dist(b.x, b.y, cap.x, cap.y) - dist(a.x, a.y, cap.x, cap.y));
  const seed = rest[0];
  const group = rest
    .filter((s) => dist(s.x, s.y, seed.x, seed.y) <= 10)
    .sort((a, b) => dist(a.x, a.y, seed.x, seed.y) - dist(b.x, b.y, seed.x, seed.y))
    .slice(0, Math.max(1, Math.min(3, n - limit)));
  const grantee = pickGrantee(p, r);
  const vassal = createRealm(p, {
    cultureId: grantee && p.world.cultures.has(grantee.cultureId) ? grantee.cultureId : domCulture(p, seed.cultures, r.cultureId),
    religionId: grantee && p.world.religions.has(grantee.religionId) ? grantee.religionId : domFaith(p, seed.religions, r.religionId),
    rulerId: grantee?.id,
    government: r.government,
    liegeId: r.id,
  });
  vassal.succession = r.succession;
  vassal.centralization = r.centralization;
  for (const s of group) transferSettlement(p, s.id, vassal.id, 'cession');
  if (r.rank >= 2) {
    chron(
      p,
      'politics',
      1,
      `The ${realmFullName(r)} grants ${group[0].name} to a vassal, the ${realmFullName(vassal)}.`,
      [
        { type: 'realm', id: r.id },
        { type: 'realm', id: vassal.id },
      ],
      { x: seed.x, y: seed.y },
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Factions
// ---------------------------------------------------------------------------------------------

export function vassalDiscontent(p: PCtx, v: Realm, liege: Realm, over: number = overextension(p, liege)): number {
  let d = 22 + liege.centralization * 8;
  if (liege.legitimacy < 55) d += (55 - liege.legitimacy) * 0.6;
  d += Math.min(18, over * 0.5);
  if (liege.stability < 50) d += (50 - liege.stability) * 0.35;
  const lastWar = v.relations[liege.id]?.lastWarTick ?? -1;
  if (lastWar >= 0) d += 14 * Math.max(0, 1 - (p.world.tick - lastWar) / years(25));
  d += hostility(p, v.religionId, liege.religionId) * 30;
  d += (1 - acceptance(p, v.cultureId, liege.cultureId)) * 20;
  const sv = strengthOf(p, v.id);
  const sl = strengthOf(p, liege.id);
  const ratio = sv / Math.max(1, sl - sv);
  if (ratio > 0.6) d += 15;
  else if (ratio < 0.2) d -= 10;
  const pers = personalityOf(p, v.rulerId);
  d += pers.ambition * 10 + pers.boldness * 5;
  d -= (v.relations[liege.id]?.opinion ?? 0) * 0.25;
  if (v.rank >= liege.rank && v.rank >= 2) d += 6;
  if (typeof v.ext.vassalSince === 'number' && p.world.tick - v.ext.vassalSince < years(5)) d += 10;
  return clamp(d, 0, 100);
}

function getFaction(r: Realm, kind: Faction['kind']): Faction | undefined {
  return r.factions.find((f) => f.kind === kind);
}

function syncFaction(
  p: PCtx,
  L: Realm,
  kind: Faction['kind'],
  realmIds: Id[],
  settlementIds: Id[],
  targetDiscontent: number,
  strength: number,
): Faction | undefined {
  let f = getFaction(L, kind);
  const empty = realmIds.length === 0 && settlementIds.length === 0;
  if (empty) {
    if (f && kind !== 'claimant') L.factions = L.factions.filter((x) => x !== f);
    else if (f) {
      f.realmIds = [];
      f.discontent = Math.max(0, f.discontent - 3);
    }
    return undefined;
  }
  if (!f) {
    f = { id: p.ctx.newId(), kind, realmIds: [], settlementIds: [], claimantId: null, strength: 0, discontent: 10 };
    L.factions.push(f);
  }
  f.realmIds = realmIds;
  f.settlementIds = settlementIds;
  f.strength = strength;
  f.discontent = clamp(f.discontent + clamp(targetDiscontent - f.discontent, -4, 5), 0, 100);
  return f;
}

export function updateFactions(p: PCtx, L: Realm): void {
  const world = p.world;
  const vassals: Realm[] = [];
  for (const id of L.vassalIds) {
    const v = realmOf(p, id);
    if (v) vassals.push(v);
  }
  // tidy: drop dead claimants, dangling members
  L.factions = L.factions.filter((f) => f.kind !== 'claimant' || charOf(p, f.claimantId));
  const unruly: Settlement[] = [];
  for (const sid of L.settlementIds) {
    const s = world.settlements.get(sid);
    if (s && s.unrest > TUNE.populistUnrest) unruly.push(s);
  }
  if (!vassals.length && !unruly.length && !L.factions.length) return;

  const total = strengthOf(p, L.id);
  const over = overextension(p, L);
  const disc = new Map<Id, number>();
  for (const v of vassals) disc.set(v.id, vassalDiscontent(p, v, L, over));

  const rel: Realm[] = [];
  const cul: Realm[] = [];
  const ind: Realm[] = [];
  const taken = new Set<Id>();
  for (const v of vassals) {
    const d = disc.get(v.id) ?? 0;
    if ((v.ext.humbledUntil ?? 0) > world.tick) continue;
    if (d >= 45 && hostility(p, v.religionId, L.religionId) > 0.45) rel.push(v);
    else if (d >= 45 && acceptance(p, v.cultureId, L.cultureId) < 0.4) cul.push(v);
    else if (d >= 50) ind.push(v);
  }
  const mean = (rs: Realm[]) => (rs.length ? rs.reduce((a, v) => a + (disc.get(v.id) ?? 0), 0) / rs.length : 0);
  const power = (rs: Realm[]) => {
    // only the strongest member actually takes the field; the rest lend moral support
    let best = 0;
    let sum = 0;
    for (const v of rs) {
      const sv = strengthOf(p, v.id);
      best = Math.max(best, sv);
      sum += sv;
    }
    const eff = best + 0.2 * (sum - best);
    return eff / Math.max(1, (total - sum) * (0.6 + L.stability / 150));
  };
  for (const [kind, group] of [
    ['religious', rel],
    ['cultural', cul],
    ['independence', ind],
  ] as [Faction['kind'], Realm[]][]) {
    for (const v of group) taken.add(v.id);
    syncFaction(p, L, kind, group.map((v) => v.id), [], group.length ? mean(group) + TUNE.factionBoost : 0, power(group));
  }
  // liberty: several restless vassals under a heavy hand
  const lib = L.centralization >= 3 ? vassals.filter((v) => !taken.has(v.id) && (disc.get(v.id) ?? 0) >= 45) : [];
  syncFaction(p, L, 'liberty', lib.length >= 2 ? lib.map((v) => v.id) : [], [], mean(lib) + TUNE.factionBoost, power(lib));
  // populist: restless settlements of the crown's own demesne
  let upop = 0;
  let allPop = 0;
  for (const sid of L.settlementIds) allPop += world.settlements.get(sid)?.pop ?? 0;
  for (const s of unruly) upop += s.pop;
  const uMean = unruly.length ? unruly.reduce((a, s) => a + s.unrest, 0) / unruly.length : 0;
  syncFaction(p, L, 'populist', [], unruly.map((s) => s.id), uMean, allPop > 0 ? (upop / allPop) * 2 : 0);
  // claimant: created by succession; backed by restless vassals
  const cf = getFaction(L, 'claimant');
  if (cf) {
    const backers = vassals.filter((v) => (disc.get(v.id) ?? 0) >= 32);
    cf.realmIds = backers.map((v) => v.id);
    cf.strength = power(backers) + (L.legitimacy < 60 ? 0.2 : 0.1);
    const target = (100 - L.legitimacy) * 0.9 + mean(backers) * 0.4 + (L.ext.regencyUntil > world.tick ? 15 : 0);
    cf.discontent = clamp(cf.discontent + clamp(target - cf.discontent, -4, 5), 0, 100);
  }
}

export function resolveFactions(p: PCtx, L: Realm): void {
  if (!L.factions.length) return;
  const world = p.world;
  if ((L.ext.factionCd ?? 0) > world.tick) return;
  const ruler = charOf(p, L.rulerId);
  const pers = personalityOf(p, ruler?.id);
  for (const f of L.factions.slice()) {
    if (f.kind === 'populist') {
      if (f.discontent >= 70 && f.strength >= 0.1 && f.settlementIds.length) {
        let worst: Settlement | undefined;
        for (const sid of f.settlementIds) {
          const s = world.settlements.get(sid);
          if (s && (!worst || s.unrest > worst.unrest)) worst = s;
        }
        if (worst && p.rng.chance(0.25)) {
          triggerRevolt(p, worst.id, 'peasant');
          f.discontent = 50;
        }
      }
      continue;
    }
    const claimant = f.kind === 'claimant';
    if (f.discontent < (claimant ? TUNE.factionFire - 8 : TUNE.factionFire) || f.strength < (claimant ? 0.3 : TUNE.factionStrength)) continue;
    // vassals strike when the crown is weak or distracted
    const opening = L.stability < 42 || L.ext.regencyUntil > world.tick || (L.ext.crisisUntil ?? 0) > world.tick || warsOf(p, L.id).length > 0 || L.legitimacy < 50;
    if (!opening) continue;
    if (!p.rng.chance(TUNE.factionMonthly + (f.discontent - TUNE.factionFire) / 400)) continue;
    const members = f.realmIds.map((i) => realmOf(p, i)).filter((x): x is Realm => !!x);
    const yieldP = clamp(0.2 + pers.compassion * 0.15 - pers.boldness * 0.15 - pers.ambition * 0.1 + (f.strength > 1 ? 0.3 : 0), 0.05, 0.8);
    if (f.kind === 'claimant') {
      members.sort((a, b) => strengthOf(p, b.id) - strengthOf(p, a.id));
      if (members.length && strengthOf(p, members[0].id) >= 0.25 * strengthOf(p, L.id)) {
        const war = p.ctx.api.military.declareWar(members[0].id, L.id, { kind: 'civil_war', targetSettlementIds: [], claimantId: f.claimantId });
        if (war) {
          chron(p, 'war', L.rank >= 2 ? 2 : 1, `Vassals of the ${realmFullName(L)} rise to place a claimant upon its throne.`, [
            { type: 'realm', id: members[0].id },
            { type: 'realm', id: L.id },
          ]);
          L.factions = L.factions.filter((x) => x !== f);
          L.ext.factionCd = world.tick + years(4);
          return;
        }
      } else if (claimantUprising(p, L, f)) {
        L.factions = L.factions.filter((x) => x !== f);
        L.ext.factionCd = world.tick + years(4);
        return;
      }
      f.discontent = 40;
      L.ext.factionCd = world.tick + years(3);
      continue;
    }
    if (!members.length) continue;
    members.sort((a, b) => strengthOf(p, b.id) - strengthOf(p, a.id));
    const leader = members[0];
    if (p.rng.chance(yieldP)) {
      // the liege yields
      if (f.kind === 'liberty') {
        L.centralization = Math.max(0, L.centralization - 1);
        chron(p, 'politics', 1, `The vassals of the ${realmFullName(L)} extract a loosening of the crown's authority.`, [{ type: 'realm', id: L.id }]);
      } else {
        if (f.kind === 'religious') L.tolerance = Math.min(2, L.tolerance + 1);
        setLiege(p, leader.id, null);
        chron(
          p,
          'politics',
          L.rank >= 2 ? 2 : 1,
          `The ${realmFullName(leader)} is released from allegiance to the ${realmFullName(L)}.`,
          [
            { type: 'realm', id: leader.id },
            { type: 'realm', id: L.id },
          ],
        );
      }
      L.factions = L.factions.filter((x) => x !== f);
      L.ext.factionCd = world.tick + years(3);
      return;
    }
    const war = p.ctx.api.military.declareWar(leader.id, L.id, { kind: 'independence', targetSettlementIds: [], claimantId: null });
    if (war) {
      chron(p, 'war', L.rank >= 2 ? 2 : 1, `The ${realmFullName(leader)} rises against its liege, the ${realmFullName(L)}.`, [
        { type: 'realm', id: leader.id },
        { type: 'realm', id: L.id },
      ]);
      L.factions = L.factions.filter((x) => x !== f);
      L.ext.factionCd = world.tick + years(4);
      return;
    }
    f.discontent = 50;
  }
}

/**
 * A claimant with no vassal backers raises the banner in the farthest province: that province breaks
 * away under the claimant as a short-lived realm which is folded back into the crown when the war ends.
 */
function claimantUprising(p: PCtx, L: Realm, f: Faction): boolean {
  const claimant = charOf(p, f.claimantId);
  if (!claimant || L.settlementIds.length < 3) return false;
  const cap = p.world.settlements.get(L.capitalId);
  if (!cap) return false;
  const far: { s: Settlement; d: number }[] = [];
  for (const sid of L.settlementIds) {
    const s = p.world.settlements.get(sid);
    if (!s || s.id === cap.id || s.occupiedBy !== null) continue;
    far.push({ s, d: dist(s.x, s.y, cap.x, cap.y) });
  }
  far.sort((a, b) => b.d - a.d);
  if (!far.length) return false;
  const seed = far[0].s;
  const base = far.slice(0, Math.max(1, Math.floor(L.settlementIds.length * 0.4))).map((x) => x.s);
  const nr = createRealm(p, {
    cultureId: p.world.cultures.has(claimant.cultureId) ? claimant.cultureId : L.cultureId,
    religionId: p.world.religions.has(claimant.religionId) ? claimant.religionId : L.religionId,
    rulerId: claimant.id,
    government: L.government,
  });
  nr.succession = L.succession;
  nr.ext.claimantOf = L.id;
  for (const s of base) transferSettlement(p, s.id, nr.id, 'independence');
  const war = p.ctx.api.military.declareWar(nr.id, L.id, { kind: 'civil_war', targetSettlementIds: [], claimantId: claimant.id });
  if (!war) {
    for (const s of base) transferSettlement(p, s.id, L.id, 'cession');
    destroyRealmInternal(p, nr.id, 'stillborn', null, true);
    return false;
  }
  // the claimant's retainers and the province's levy take the field at once
  let men = 0;
  for (const s of base) men += Math.max(num(s.manpower) * 0.8, s.pop * 0.12);
  p.ctx.api.military.spawnArmy({
    realmId: nr.id,
    x: seed.x,
    y: seed.y,
    soldiers: Math.max(60, Math.round(men * (1 + clamp((60 - L.legitimacy) / 60, 0, 0.5)))),
    leaderId: claimant.id,
    warId: war.id,
    homeSettlementId: seed.id,
  });
  chron(
    p,
    'war',
    L.rank >= 2 ? 2 : 1,
    `A rival claimant raises his banner at ${seed.name}, contesting the throne of the ${realmFullName(L)}.`,
    [
      { type: 'realm', id: L.id },
      { type: 'character', id: claimant.id },
    ],
    { x: seed.x, y: seed.y },
  );
  return true;
}

// ---------------------------------------------------------------------------------------------
// Revolts
// ---------------------------------------------------------------------------------------------

function polState(s: Settlement): { um: number; last: number; rebelId: Id | null } {
  const e = s.ext;
  if (!e.pol) e.pol = { um: 0, last: -1e9, rebelId: null };
  return e.pol;
}

export function triggerRevolt(p: PCtx, settlementId: Id, kind: string): Realm | null {
  const { world, ctx } = p;
  const s = world.settlements.get(settlementId);
  if (!s) return null;
  const owner = realmOf(p, s.realmId);
  if (!owner || s.occupiedBy !== null) return null;
  const st = polState(s);
  if (world.tick - st.last < TUNE.revoltSettlementCooldown) return null;
  if (world.tick - (owner.ext.lastRevolt ?? -1e9) < TUNE.revoltRealmCooldown) return null;
  if (st.rebelId !== null && realmOf(p, st.rebelId)) return null;
  if (owner.settlementIds.length < 2) return null;

  let cultureId = owner.cultureId;
  let religionId = owner.religionId;
  const localCulture = domCulture(p, s.cultures, owner.cultureId);
  const localFaith = domFaith(p, s.religions, owner.religionId);
  if (kind === 'religious') religionId = localFaith;
  else if (kind === 'cultural') cultureId = localCulture;
  else if (kind === 'peasant') {
    cultureId = localCulture;
    religionId = localFaith;
  }
  const rebels = createRealm(p, { cultureId, religionId, landless: true, name: s.name, government: 'tribal' });
  rebels.ext.rebel = { kind, settlementId: s.id, ownerId: owner.id };
  // rebels muster from the town and its restless neighbours; a weak or distracted crown faces more of them
  let men = s.pop * 0.15;
  for (const oid of owner.settlementIds) {
    const o = world.settlements.get(oid);
    if (o && o.id !== s.id && o.unrest > 18 && dist(o.x, o.y, s.x, s.y) <= 12) men += o.pop * 0.04;
  }
  const weak =
    clamp((55 - owner.stability) / 40, 0, 1) + (owner.warIds.length > 0 ? 0.3 : 0) + ((owner.ext.regencyUntil ?? 0) > world.tick ? 0.2 : 0);
  // risings grow with the populous cities of the later ages
  const most = 900 * (1 + 0.6 * modernityOf(p, owner.cultureId));
  const soldiers = clamp(Math.round(Math.max(num(s.manpower) * 0.8, men) * (1 + weak * 0.8)), 30, most);
  const army = ctx.api.military.spawnArmy({
    realmId: rebels.id,
    x: s.x,
    y: s.y,
    soldiers,
    isRebel: true,
    leaderId: rebels.rulerId,
    homeSettlementId: s.id,
  });
  const war = ctx.api.military.declareWar(rebels.id, owner.id, {
    kind: 'revolt',
    targetSettlementIds: [s.id],
    claimantId: null,
  });
  if (!war) {
    if (army && typeof army.id === 'number') ctx.api.military.disbandArmy(army.id);
    destroyRealmInternal(p, rebels.id, 'revolt failed', null, true);
    return null;
  }
  st.last = world.tick;
  st.rebelId = rebels.id;
  st.um = 0;
  owner.ext.lastRevolt = world.tick;
  owner.stability = Math.max(0, owner.stability - 5);
  const ownerName = realmFullName(owner);
  const cn = world.cultures.get(localCulture)?.name;
  const fn = world.religions.get(localFaith)?.name;
  const text =
    kind === 'religious'
      ? `Zealots of ${s.name}${fn ? ` loyal to ${fn}` : ''} rise against the ${ownerName}.`
      : kind === 'cultural'
        ? `The ${cn ? cn + ' ' : ''}people of ${s.name} rise against the ${ownerName}, demanding a nation of their own.`
        : kind === 'noble' || kind === 'independence'
          ? `The lords of ${s.name} raise their banners against the ${ownerName}.`
          : `Peasants of ${s.name} rise in revolt against the ${ownerName}.`;
  const imp: 1 | 2 = (kind === 'religious' || kind === 'cultural') && owner.rank >= 2 ? 2 : 1;
  chron(p, 'war', imp, text, [{ type: 'settlement', id: s.id }, { type: 'realm', id: owner.id }], { x: s.x, y: s.y });
  return rebels;
}

/** Choose the revolt kind for a restless settlement. */
export function revoltKind(p: PCtx, s: Settlement, owner: Realm): string {
  const f = dominant(s.religions);
  const c = dominant(s.cultures);
  if (f >= 0 && f !== owner.religionId && shareOf(s.religions, f) > 0.5) return 'religious';
  if (c >= 0 && c !== owner.cultureId && shareOf(s.cultures, c) > 0.5) return 'cultural';
  return 'peasant';
}

/** Monthly: settlements with sustained disaffection rise in revolt. */
export function monthlyUnrest(p: PCtx): void {
  const overs = new Map<Id, number>();
  for (const s of p.world.settlements.values()) {
    const owner = realmOf(p, s.realmId);
    if (!owner || owner.ext.rebel || owner.settlementIds.length < 2) continue;
    let over = overs.get(owner.id);
    if (over === undefined) {
      over = overextension(p, owner);
      overs.set(owner.id, over);
    }
    const st = polState(s);
    const d = disaffection(p, s, owner, over);
    if (d > TUNE.revolt) st.um++;
    else st.um = Math.max(0, st.um - 1);
    if (st.um < TUNE.revoltMonths) continue;
    // crowns that already tremble draw revolts far more readily than calm ones
    const shaky = 0.5 + clamp((60 - owner.stability) / 30, 0, 1.5);
    if (!p.rng.chance(clamp((TUNE.revoltBase + (d - TUNE.revolt) / 30000) * shaky, 0, 0.03))) continue;
    triggerRevolt(p, s.id, revoltKind(p, s, owner));
  }
}

// ---------------------------------------------------------------------------------------------
// Collapse
// ---------------------------------------------------------------------------------------------

/** Shatter an over-extended realm: far provinces break away as successor states, vassals go free. */
export function collapseRealm(p: PCtx, r: Realm, cause: string): void {
  const name = realmFullName(r);
  const rank = r.rank;
  for (const vid of r.vassalIds.slice()) setLiege(p, vid, null);
  const cap = p.world.settlements.get(r.capitalId);
  const away: Id[] = [];
  for (const sid of r.settlementIds) {
    const s = p.world.settlements.get(sid);
    if (!s || sid === r.capitalId) continue;
    if (cap && dist(s.x, s.y, cap.x, cap.y) <= 12) continue;
    away.push(sid);
  }
  if (away.length) fragment(p, r, away, 'collapse');
  r.ext.lowStab = 0;
  r.stability = 40;
  r.legitimacy = Math.min(r.legitimacy, 45);
  r.centralization = Math.max(0, r.centralization - 1);
  r.ext.crisisUntil = p.world.tick + years(8);
  chron(
    p,
    'politics',
    rank >= 3 ? 3 : 2,
    rank >= 4 ? `The ${name} collapses${cause ? ' amid ' + cause : ''}.` : `The ${name} collapses into rival successor states${cause ? ' amid ' + cause : ''}.`,
    [{ type: 'realm', id: r.id }],
    cap ? { x: cap.x, y: cap.y } : undefined,
  );
}

/** A weak succession in an over-extended realm can tear it apart. */
export function successionStrain(p: PCtx, r: Realm, minor: boolean): void {
  if (r.landless || r.ext.rebel || r.settlementIds.length + r.vassalIds.length * 2 < 6) return;
  const over = overextension(p, r);
  if (over < 6) return;
  const chance = (over / TUNE.overextMax) * 0.3 * (minor ? 1.6 : 1) * (r.legitimacy < 60 ? 1.3 : 1);
  if (!p.rng.chance(chance)) return;
  collapseRealm(p, r, 'a disputed succession');
}

export function monthlyCollapse(p: PCtx, r: Realm): void {
  if (r.landless || r.ext.rebel) return;
  const low = r.ext.lowStab ?? 0;
  if (low < TUNE.driftMonths) return;
  const treeSize = r.settlementIds.length + r.vassalIds.length * 2;
  if (r.rank < 2 && treeSize < 5) return;
  const over = overextension(p, r);
  // vassals drift away first
  for (const vid of r.vassalIds.slice()) {
    const v = realmOf(p, vid);
    if (v && vassalDiscontent(p, v, r, over) >= 52 && p.rng.chance(0.1)) {
      setLiege(p, vid, null);
      addOpinion(p, vid, r.id, -10);
      chron(p, 'politics', r.rank >= 3 && v.rank >= 2 ? 2 : 1, `The ${realmFullName(v)} throws off the rule of the ${realmFullName(r)}.`, [
        { type: 'realm', id: v.id },
        { type: 'realm', id: r.id },
      ]);
    }
  }
  if (low < TUNE.collapseMonths || treeSize < 5) return;
  collapseRealm(p, r, '');
}

export function monthlyFactions(p: PCtx): void {
  for (const r of liveRealms(p)) {
    if (r.ext.rebel) continue;
    updateFactions(p, r);
    resolveFactions(p, r);
    monthlyCollapse(p, r);
  }
}

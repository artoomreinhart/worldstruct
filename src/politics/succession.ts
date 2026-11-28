// Succession: what happens when a ruler dies.

import { dist } from '../core/grid';
import { addMod, ageOf, clamp, isAlive, realmPop, realmSettlements, years } from '../core/util';
import type { Character, Faction, Id, Realm } from '../core/types';
import { charOf, chron, realmOf, type PCtx } from './base';
import { addClaim, addOpinion, relation } from './diplomacy';
import { genderLawOk, isHereditary, realmFullName, realmRulerTitle } from './info';
import {
  createRealm,
  destroyRealmInternal,
  ensureRuler,
  makeRuler,
  setLiege,
  setRuler,
  transferSettlement,
} from './realms';
import { successionStrain } from './vassals';

type Kin = 'child' | 'sibling' | 'kin' | 'none';

function kinOf(c: Character, dead: Character): Kin {
  if (c.fatherId === dead.id || c.motherId === dead.id || dead.childIds.includes(c.id)) return 'child';
  if (
    (c.fatherId !== null && c.fatherId === dead.fatherId) ||
    (c.motherId !== null && c.motherId === dead.motherId)
  )
    return 'sibling';
  if (c.dynastyId !== null && c.dynastyId === dead.dynastyId) return 'kin';
  return 'none';
}

const relWord = (k: Kin, sex: 'm' | 'f'): string =>
  k === 'child'
    ? sex === 'm'
      ? 'son'
      : 'daughter'
    : k === 'sibling'
      ? sex === 'm'
        ? 'brother'
        : 'sister'
      : sex === 'm'
        ? 'kinsman'
        : 'kinswoman';

function nameOf(p: PCtx, c: Character): string {
  const f = p.ctx.api.characters.fullName(c.id);
  return typeof f === 'string' && f ? f : c.name || 'a nameless noble';
}

/** Candidate pool: the characters module's list, or a simple kin-based fallback. */
function heirPool(p: PCtx, realm: Realm, dead: Character): Character[] {
  const raw = p.ctx.api.characters.heirs(dead.id, realm.succession, realm.genderLaw);
  let ids: Id[];
  if (Array.isArray(raw)) ids = raw;
  else {
    const kids = dead.childIds
      .map((i) => p.world.characters.get(i))
      .filter((c): c is Character => !!c)
      .sort((a, b) => a.birthTick - b.birthTick)
      .filter((c) => genderLawOk(realm.genderLaw, c.sex));
    ids = kids.map((c) => c.id);
  }
  const out: Character[] = [];
  for (const id of ids) {
    const c = charOf(p, id);
    if (c && c.id !== dead.id && !out.includes(c)) out.push(c);
  }
  return out;
}

function courtCandidates(p: PCtx, realm: Realm, dead: Character): Character[] {
  const out: Character[] = [];
  const push = (c: Character | undefined) => {
    if (!c || c.id === dead.id || out.includes(c)) return;
    if (ageOf(p.world, c) < 16) return;
    if (c.rulerOf !== null && c.rulerOf !== realm.id) return;
    out.push(c);
  };
  for (const k in realm.council) push(charOf(p, realm.council[k]));
  const court = p.ctx.api.characters.courtOf(realm.id);
  if (Array.isArray(court)) for (const c of court) push(isAlive(c) ? c : undefined);
  else for (const c of p.world.characters.values()) if (c.realmId === realm.id && isAlive(c)) push(c);
  return out;
}

function skillSum(c: Character): number {
  const s = c.skills;
  return s.diplomacy + s.martial + s.stewardship + s.intrigue * 0.5 + s.learning * 0.5;
}

// ---------------------------------------------------------------------------------------------

export function onRulerDied(p: PCtx, deadId: Id): void {
  const dead = p.world.characters.get(deadId);
  if (!dead || dead.rulerOf === null) return;
  const realm = realmOf(p, dead.rulerOf);
  if (!realm) {
    dead.rulerOf = null;
    return;
  }
  if (realm.rulerId !== dead.id) {
    dead.rulerOf = null;
    return;
  }
  succeed(p, realm, dead);
  if (realm.destroyedTick === null) ensureRuler(p, realm);
}

function succeed(p: PCtx, realm: Realm, dead: Character): void {
  const law = realm.succession;
  const pool = heirPool(p, realm, dead);
  if (isHereditary(law)) {
    if (pool.length === 0) return noHeir(p, realm, dead);
    return inherit(p, realm, dead, pool);
  }
  const winner = elect(p, realm, dead, pool);
  if (!winner) return noHeir(p, realm, dead);
  const contested = pool.length > 1;
  const strongest = law === 'strongest';
  setRuler(p, realm.id, winner.id, strongest ? 'seized the rule' : 'election');
  if (!strongest) realm.legitimacy = clamp(realm.legitimacy + 3, 0, 100);
  else realm.legitimacy = contested ? 52 : 62;
  for (const c of pool) {
    if (c.id !== winner.id && kinOf(c, dead) !== 'none' && !c.claims.includes(realm.id)) c.claims.push(realm.id);
  }
  maybeClaimantFaction(p, realm, pool, winner);
  const split = tribalSplit(p, realm, dead, pool, winner);
  const word = strongest ? (contested ? 'seizes the rule of' : 'takes the rule of') : law === 'theocratic' ? 'is appointed to rule' : 'is chosen to lead';
  const k = kinOf(winner, dead);
  const tail = k === 'none' ? '' : `, ${dead.sex === 'm' ? 'his' : 'her'} ${relWord(k, winner.sex)}`;
  chron(
    p,
    'politics',
    1,
    law === 'theocratic' || !strongest
      ? `${nameOf(p, winner)}${tail} ${word} the ${realmFullName(realm)} after the death of ${nameOf(p, dead)}.`
      : `After the death of ${nameOf(p, dead)}, ${nameOf(p, winner)}${tail} ${word} the ${realmFullName(realm)}.`,
    [
      { type: 'realm', id: realm.id },
      { type: 'character', id: winner.id },
    ],
  );
  if (split) split();
}

/**
 * Tribal custom: a defeated rival of age may part ways with a following instead of submitting, carrying
 * off the farthest settlements as a new tribe. Returns the chronicle step to run after the main entry.
 */
function tribalSplit(p: PCtx, realm: Realm, dead: Character, pool: Character[], winner: Character): (() => void) | undefined {
  if (!(realm.succession === 'strongest' || realm.succession === 'tanistry')) return undefined;
  if (realm.settlementIds.length < 3 || realm.liegeId !== null) return undefined;
  const rival = pool.find((c) => c.id !== winner.id && ageOf(p.world, c) >= 18 && c.rulerOf === null && kinOf(c, dead) !== 'none');
  if (!rival || !p.rng.chance(0.3)) return undefined;
  const cap = p.world.settlements.get(realm.capitalId);
  if (!cap) return undefined;
  const rest = realm.settlementIds
    .map((i) => p.world.settlements.get(i))
    .filter((s): s is NonNullable<typeof s> => !!s && s.id !== cap.id && s.occupiedBy === null)
    .sort((a, b) => dist(b.x, b.y, cap.x, cap.y) - dist(a.x, a.y, cap.x, cap.y));
  if (rest.length === 0) return undefined;
  const take = rest.slice(0, Math.max(1, Math.floor(realm.settlementIds.length / 3)));
  const nr = createRealm(p, {
    cultureId: p.world.cultures.has(rival.cultureId) ? rival.cultureId : realm.cultureId,
    religionId: p.world.religions.has(rival.religionId) ? rival.religionId : realm.religionId,
    rulerId: rival.id,
    government: realm.government,
  });
  nr.succession = realm.succession;
  for (const s of take) transferSettlement(p, s.id, nr.id, 'partition');
  nr.legitimacy = 60;
  addOpinion(p, realm.id, nr.id, -15);
  addClaim(p, nr.id, cap.id);
  addClaim(p, realm.id, take[0].id);
  return () =>
    chron(
      p,
      'politics',
      1,
      `${nameOf(p, rival)} will not kneel to ${nameOf(p, winner)} and leads a following out of the ${realmFullName(realm)}, founding the ${realmFullName(nr)}.`,
      [
        { type: 'realm', id: realm.id },
        { type: 'realm', id: nr.id },
      ],
    );
}

// ---- hereditary -----------------------------------------------------------------------------

function inherit(p: PCtx, realm: Realm, dead: Character, pool: Character[]): void {
  const heir = pool[0];
  const heirRealm = heir.rulerOf !== null && heir.rulerOf !== realm.id ? realmOf(p, heir.rulerOf) : undefined;
  if (heirRealm) return union(p, realm, heirRealm, heir, dead);
  if (realm.succession === 'partition' && realm.settlementIds.length >= 2) {
    const others = pool
      .slice(1)
      .filter((c) => kinOf(c, dead) === 'child' && c.rulerOf === null)
      .slice(0, Math.min(3, realm.settlementIds.length - 1));
    if (others.length) return partition(p, realm, dead, heir, others);
  }
  install(p, realm, dead, heir, pool);
}

function install(p: PCtx, realm: Realm, dead: Character, heir: Character, pool: Character[], quiet = false): void {
  setRuler(p, realm.id, heir.id, 'inheritance');
  const k = kinOf(heir, dead);
  realm.legitimacy = clamp(realm.legitimacy + (k === 'child' ? 4 : k === 'none' ? -15 : -4), 0, 100);
  const age = ageOf(p.world, heir);
  if (age < 16) {
    const until = heir.birthTick + years(16);
    realm.legitimacy = clamp(realm.legitimacy - 12, 0, 100);
    realm.ext.regencyUntil = until;
    addMod(realm.mods, { id: 'regency', label: 'Regency', untilTick: until, effects: { stability: -6, legitimacy: -4 } });
  }
  for (const c of pool) {
    if (c.id === heir.id) continue;
    const kk = kinOf(c, dead);
    if (kk !== 'none' && !c.claims.includes(realm.id)) c.claims.push(realm.id);
  }
  maybeClaimantFaction(p, realm, pool, heir);
  if (quiet) return;
  const word = k === 'none' ? '' : `${dead.sex === 'm' ? 'his' : 'her'} ${relWord(k, heir.sex)} `;
  const regent = age < 16 ? ' A regency governs until the heir comes of age.' : '';
  chron(
    p,
    'politics',
    1,
    `${nameOf(p, dead)} dies and the ${realmFullName(realm)} passes to ${word}${nameOf(p, heir)}.${regent}`,
    [
      { type: 'realm', id: realm.id },
      { type: 'character', id: heir.id },
    ],
  );
  successionStrain(p, realm, age < 16);
}

function maybeClaimantFaction(p: PCtx, realm: Realm, pool: Character[], winner: Character): void {
  if (realm.factions.some((f) => f.kind === 'claimant')) return;
  const rival = pool.find(
    (c) => c.id !== winner.id && c.realmId === realm.id && c.claims.includes(realm.id) && ageOf(p.world, c) >= 16,
  );
  if (!rival || !p.rng.chance(0.5)) return;
  const f: Faction = {
    id: p.ctx.newId(),
    kind: 'claimant',
    realmIds: [],
    settlementIds: [],
    claimantId: rival.id,
    strength: 0,
    discontent: 25,
  };
  realm.factions.push(f);
}

function realmSize(p: PCtx, r: Realm): number {
  return realmSettlements(p.world, r.id, true).length * 1e6 + realmPop(p.world, r.id, true);
}

function union(p: PCtx, realm: Realm, heirRealm: Realm, heir: Character, dead: Character): void {
  const aName = realmFullName(realm);
  const bName = realmFullName(heirRealm);
  const bigIsHeir = realmSize(p, heirRealm) >= realmSize(p, realm);
  const topRank = Math.max(realm.rank, heirRealm.rank);
  let winnerId: Id;
  if (bigIsHeir) {
    destroyRealmInternal(p, realm.id, 'union', heirRealm.id, true);
    heirRealm.legitimacy = clamp(heirRealm.legitimacy + 5, 0, 100);
    heirRealm.prestige += 20;
    winnerId = heirRealm.id;
  } else {
    setRuler(p, heirRealm.id, null, 'union');
    destroyRealmInternal(p, heirRealm.id, 'union', realm.id, true);
    install(p, realm, dead, heir, [heir], true);
    realm.prestige += 20;
    winnerId = realm.id;
  }
  const w = realmOf(p, winnerId);
  chron(
    p,
    'politics',
    topRank >= 4 ? 3 : topRank >= 2 ? 2 : 1,
    bigIsHeir
      ? `The ${aName} passes by inheritance to ${nameOf(p, heir)}, and is united with the ${bName}.`
      : `${nameOf(p, heir)} inherits the ${aName} and unites it with the ${bName}.`,
    w ? [{ type: 'realm', id: w.id }] : [],
  );
}

function partition(p: PCtx, realm: Realm, dead: Character, heir: Character, others: Character[]): void {
  const { world } = p;
  const capital = world.settlements.get(realm.capitalId);
  const rest = realm.settlementIds.filter((s) => s !== realm.capitalId && world.settlements.has(s));
  const quota = Math.max(1, Math.floor(rest.length / (others.length + 1)));
  const origin = capital ?? world.settlements.get(rest[0]);
  const unassigned = new Set(rest);
  const shares: Id[][] = [];
  for (let k = 0; k < others.length && unassigned.size > 0; k++) {
    // seed: the unassigned settlement farthest from the capital, then its nearest neighbours
    let seed: Id | null = null;
    let sd = -1;
    for (const sid of unassigned) {
      const s = world.settlements.get(sid)!;
      const d = origin ? dist(s.x, s.y, origin.x, origin.y) : 0;
      if (d > sd) {
        sd = d;
        seed = sid;
      }
    }
    if (seed === null) break;
    const seedS = world.settlements.get(seed)!;
    const near = [...unassigned].sort((a, b) => {
      const sa = world.settlements.get(a)!;
      const sb = world.settlements.get(b)!;
      return dist(sa.x, sa.y, seedS.x, seedS.y) - dist(sb.x, sb.y, seedS.x, seedS.y);
    });
    const share = near.slice(0, quota);
    for (const s of share) unassigned.delete(s);
    shares.push(share);
  }
  const fullBefore = realmFullName(realm);
  install(p, realm, dead, heir, [], true);
  const newRealms: Realm[] = [];
  for (let k = 0; k < shares.length; k++) {
    const child = others[k];
    const nr = createRealm(p, {
      cultureId: world.cultures.has(child.cultureId) ? child.cultureId : realm.cultureId,
      religionId: world.religions.has(child.religionId) ? child.religionId : realm.religionId,
      rulerId: child.id,
      government: realm.government,
    });
    nr.succession = realm.succession;
    nr.centralization = realm.centralization;
    for (const sid of shares[k]) transferSettlement(p, sid, nr.id, 'partition');
    nr.legitimacy = 65;
    newRealms.push(nr);
    if (realm.government === 'feudal' && p.rng.chance(0.2)) {
      setLiege(p, nr.id, realm.id);
    } else {
      // mutual claims on the neighbouring half
      const mine = realm.settlementIds.map((i) => world.settlements.get(i)).filter((s) => !!s);
      const theirs = shares[k].map((i) => world.settlements.get(i)).filter((s) => !!s);
      if (mine[0]) addClaim(p, nr.id, mine[0].id);
      if (theirs[0]) addClaim(p, realm.id, theirs[0].id);
      addOpinion(p, realm.id, nr.id, -12);
      if (p.rng.chance(0.4)) {
        relation(p, realm.id, nr.id).rivalry = true;
        relation(p, nr.id, realm.id).rivalry = true;
      }
    }
  }
  if (newRealms.length === 0) {
    // nothing to carve out: behaves like primogeniture
    return;
  }
  const names = newRealms.map((r) => realmFullName(r)).join(' and ');
  chron(
    p,
    'politics',
    realm.rank >= 4 ? 3 : realm.rank >= 1 ? 2 : 1,
    `The ${fullBefore} is partitioned among the children of ${nameOf(p, dead)}: ${nameOf(p, heir)} keeps the core, while ${names} ${newRealms.length > 1 ? 'break' : 'breaks'} away.`,
    [{ type: 'realm', id: realm.id }, ...newRealms.map((r) => ({ type: 'realm' as const, id: r.id }))],
  );
}

// ---- elections ------------------------------------------------------------------------------

function elect(p: PCtx, realm: Realm, dead: Character, pool: Character[]): Character | undefined {
  let cands = pool.filter((c) => ageOf(p.world, c) >= 16 && (c.rulerOf === null || c.rulerOf === realm.id));
  if (cands.length === 0 && (realm.succession === 'open' || realm.succession === 'elective' || realm.succession === 'theocratic')) {
    cands = courtCandidates(p, realm, dead);
  }
  if (cands.length === 0) return undefined;
  const electors: Character[] = [];
  for (const vid of realm.vassalIds) {
    const c = charOf(p, realmOf(p, vid)?.rulerId);
    if (c) electors.push(c);
  }
  for (const k in realm.council) {
    const c = charOf(p, realm.council[k]);
    if (c && !electors.includes(c)) electors.push(c);
  }
  electors.length = Math.min(electors.length, 8);
  const law = realm.succession;
  let best: Character | undefined;
  let bestScore = -Infinity;
  for (const c of cands) {
    const s = c.skills;
    let score: number;
    switch (law) {
      case 'open':
        score = s.diplomacy + s.stewardship + s.learning * 0.5 + c.prestige / 25;
        break;
      case 'strongest':
        score = s.martial * 1.2 + s.prowess + c.prestige / 15;
        break;
      case 'theocratic':
        score = s.learning + c.piety / 10 + s.diplomacy * 0.5;
        break;
      case 'tanistry':
        score = s.martial + s.diplomacy + (kinOf(c, dead) !== 'none' ? 6 : 0);
        break;
      default:
        score = s.diplomacy + s.stewardship + s.martial * 0.5 + (kinOf(c, dead) !== 'none' ? 4 : 0) + c.prestige / 20;
    }
    for (const e of electors) {
      if (e.id === c.id) continue;
      const o = p.ctx.api.characters.opinion(e.id, c.id);
      if (typeof o === 'number' && Number.isFinite(o)) score += o / 40;
    }
    score += p.rng.range(0, 3);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

// ---- no heir --------------------------------------------------------------------------------

function noHeir(p: PCtx, realm: Realm, dead: Character): void {
  const fullName = realmFullName(realm);
  const rank = realm.rank;
  const liege = realmOf(p, realm.liegeId);
  if (realm.landless) {
    destroyRealmInternal(p, realm.id, 'leaderless', null, true);
    return;
  }
  if (liege && p.rng.chance(0.5)) {
    chron(
      p,
      'politics',
      rank >= 2 ? 2 : 1,
      `${nameOf(p, dead)} dies without heir and the ${fullName} reverts to its liege, the ${realmFullName(liege)}.`,
      [{ type: 'realm', id: realm.id }],
    );
    destroyRealmInternal(p, realm.id, 'escheat', liege.id, true);
    return;
  }
  const cands = courtCandidates(p, realm, dead);
  const big = realm.settlementIds.length >= 6 || realm.vassalIds.length >= 2 || rank >= 3;
  if (big && (cands.length === 0 || (rank >= 3 && p.rng.chance(0.3)))) {
    chron(
      p,
      'politics',
      rank >= 4 ? 3 : rank >= 2 ? 2 : 1,
      `${nameOf(p, dead)} dies without heir; the ${fullName} shatters into rival successor states.`,
      [{ type: 'realm', id: realm.id }],
    );
    destroyRealmInternal(p, realm.id, 'shattered', null, true);
    return;
  }
  if (cands.length) {
    let best = cands[0];
    let bs = -Infinity;
    for (const c of cands) {
      let sc = skillSum(c) + p.rng.range(0, 4);
      for (const k in realm.council) if (realm.council[k] === c.id) sc += 4;
      if (kinOf(c, dead) !== 'none') sc += 5;
      if (sc > bs) {
        bs = sc;
        best = c;
      }
    }
    setRuler(p, realm.id, best.id, 'usurpation');
    if (best.dynastyId === null || best.dynastyId === dead.dynastyId) {
      const d = p.ctx.api.characters.createDynasty(best.cultureId, best.id);
      if (d && typeof d === 'object') {
        best.dynastyId = d.id;
        if (!d.memberIds.includes(best.id)) d.memberIds.push(best.id);
      }
    }
    chron(
      p,
      'politics',
      rank >= 3 ? 2 : 1,
      `${nameOf(p, dead)} dies without heir; ${nameOf(p, best)} seizes the ${realmRulerTitle(realm, best.sex)}'s seat of the ${fullName} and founds a new dynasty.`,
      [
        { type: 'realm', id: realm.id },
        { type: 'character', id: best.id },
      ],
    );
    return;
  }
  const c = makeRuler(p, realm.id, realm.cultureId, realm.religionId);
  if (c) {
    setRuler(p, realm.id, c.id, 'rebuilt');
    chron(p, 'politics', 1, `${nameOf(p, dead)} dies without heir; a new line takes the ${fullName}.`, [
      { type: 'realm', id: realm.id },
    ]);
  }
}

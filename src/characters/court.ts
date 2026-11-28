// Courts, households, council, commanders, marriage.

import type { Character, CharacterRole, Id, Realm, Sex } from '../core/types';
import { clamp } from '../core/util';
import {
  ADULT_AGE,
  addBio,
  addOpinion,
  ageYears,
  areSiblings,
  closeKin,
  createCharacter,
  getChar,
  getLiving,
  houseFor,
  isParentOf,
  moveToRealm,
  recordReign,
} from './core';
import { opinion } from './opinion';
import { heirs } from './succession';
import { invalidateCourts, realmOf, st, syncLiving, type M } from './state';

export const COURT_TARGET_MIN = 6;
export const COURT_SOFT_CAP = 13;
export const LIVING_BUDGET = 1500;

// ---------------------------------------------------------------------------
// court lookup
// ---------------------------------------------------------------------------

export function courtOf(m: M, realmId: Id): Character[] {
  syncLiving(m);
  const { world } = m;
  if (m.courtDirty || m.courtTick !== world.tick) {
    m.courtCache.clear();
    for (const id of m.living) {
      const c = world.characters.get(id);
      if (!c || c.realmId === null) continue;
      let l = m.courtCache.get(c.realmId);
      if (!l) m.courtCache.set(c.realmId, (l = []));
      l.push(c);
    }
    m.courtTick = world.tick;
    m.courtDirty = false;
  }
  const l = m.courtCache.get(realmId);
  return l ? l.slice() : [];
}

/** Realms within ~14 tiles of the given realm (or in a vassal relationship). Refreshed yearly. */
export function neighbours(m: M, realmId: Id): Id[] {
  const { world } = m;
  const year = Math.floor(world.tick / 360);
  if (m.nbrYear !== year || m.nbrCache.size === 0) {
    m.nbrYear = year;
    m.nbrCache.clear();
    const pts: { x: number; y: number; r: Id }[] = [];
    for (const s of world.settlements.values()) pts.push({ x: s.x, y: s.y, r: s.realmId });
    const adj = new Map<Id, Set<Id>>();
    const link = (a: Id, b: Id): void => {
      if (a === b) return;
      let sa = adj.get(a);
      if (!sa) adj.set(a, (sa = new Set()));
      sa.add(b);
      let sb = adj.get(b);
      if (!sb) adj.set(b, (sb = new Set()));
      sb.add(a);
    };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      for (let j = i + 1; j < pts.length; j++) {
        const q = pts[j];
        if (p.r === q.r) continue;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        if (dx * dx + dy * dy <= 196) link(p.r, q.r);
      }
    }
    for (const r of world.realms.values()) {
      if (r.destroyedTick !== null) continue;
      if (r.liegeId !== null) link(r.id, r.liegeId);
    }
    for (const [k, v] of adj) m.nbrCache.set(k, [...v]);
    if (m.nbrCache.size === 0) m.nbrCache.set(-1, []);
  }
  return m.nbrCache.get(realmId) ?? [];
}

// ---------------------------------------------------------------------------
// generated nobles
// ---------------------------------------------------------------------------

export function makeNoble(
  m: M,
  realm: Realm,
  o: { sex?: Sex; age?: number; role?: CharacterRole; dynastyId?: Id | null; bonus?: Record<string, number>; traits?: string[]; cultureId?: Id; religionId?: Id } = {},
): Character {
  const cultureId = o.cultureId ?? realm.cultureId;
  return createCharacter(m, {
    cultureId,
    religionId: o.religionId ?? realm.religionId,
    sex: o.sex,
    age: o.age ?? m.rng.int(18, 42),
    dynastyId: o.dynastyId !== undefined ? o.dynastyId : houseFor(m, cultureId),
    realmId: realm.id,
    role: o.role ?? 'courtier',
    skillBonus: o.bonus as any,
    traits: o.traits,
  });
}

const softRole = (c: Character): boolean => c.role === 'courtier' || c.role === 'councillor' || c.role === 'priest' || c.role === 'wanderer';
export function setRoleSoft(c: Character, role: CharacterRole): void {
  if (softRole(c)) c.role = role;
}

// ---------------------------------------------------------------------------
// household generation and upkeep
// ---------------------------------------------------------------------------

export function ensureHousehold(m: M, realm: Realm): void {
  const ruler = getLiving(m, realm.rulerId);
  if (!ruler) return;
  const { rng } = m;
  if (ruler.realmId !== realm.id) {
    ruler.realmId = realm.id;
    invalidateCourts(m);
  }
  if (ruler.rulerOf === realm.id) {
    ruler.role = 'ruler';
    recordReign(m, realm.id, ruler);
  }
  if (!ruler.ext.household) {
    ruler.ext.household = true;
    const age = ageYears(m, ruler);
    let spouse = ruler.spouseIds.map((id) => getLiving(m, id)).find((c) => !!c);
    if (!spouse && age >= ADULT_AGE && !(age > 55 && rng.chance(0.6))) {
      const sex: Sex = ruler.sex === 'm' ? 'f' : 'm';
      const sage = clamp(age + rng.int(-7, 3), ADULT_AGE, 60);
      const noble = makeNoble(m, realm, { sex, age: sage, role: 'consort' });
      if (m.api.marry(ruler.id, noble.id)) spouse = noble;
      else noble.role = 'courtier';
    }
    if (ruler.childIds.length === 0 && age >= 20) {
      const father = ruler.sex === 'm' ? ruler : spouse;
      const mother = ruler.sex === 'f' ? ruler : spouse;
      const limit = Math.min(age - 17, spouse ? ageYears(m, spouse) - 17 : age - 17, 22);
      const n = limit < 0 ? 0 : rng.int(0, Math.min(3, Math.floor(limit / 5) + (limit > 0 ? 1 : 0)));
      for (let i = 0; i < n; i++) {
        const k = createCharacter(m, {
          cultureId: ruler.cultureId,
          religionId: ruler.religionId,
          age: rng.int(1, Math.max(1, limit)),
          fatherId: father ? father.id : null,
          motherId: mother ? mother.id : null,
          realmId: realm.id,
        });
        void k;
      }
    }
    const extra = courtOf(m, realm.id).length < 8 ? rng.int(1, 3) : 0;
    for (let i = 0; i < extra; i++) addCourtier(m, realm, ruler);
  }
  topUp(m, realm);
}

/** A sibling/cousin of the ruler (40%) or a local noble. */
export function addCourtier(m: M, realm: Realm, ruler: Character | undefined): Character {
  const { rng } = m;
  if (ruler && rng.chance(0.4)) {
    const ra = ageYears(m, ruler);
    return createCharacter(m, {
      cultureId: ruler.cultureId,
      religionId: ruler.religionId,
      age: clamp(ra + rng.int(-9, 9), ADULT_AGE, 60),
      dynastyId: ruler.dynastyId,
      fatherId: ruler.fatherId,
      motherId: ruler.motherId,
      realmId: realm.id,
    });
  }
  return makeNoble(m, realm, {});
}

export function topUp(m: M, realm: Realm): void {
  const ruler = getLiving(m, realm.rulerId);
  const court = courtOf(m, realm.id);
  const adults = court.filter((c) => c.id !== realm.rulerId && ageYears(m, c) >= ADULT_AGE);
  let need = 0;
  if (adults.length < 3) need = 3 - adults.length;
  else if (court.length < COURT_TARGET_MIN && m.rng.chance(0.5)) need = 1;
  if (need > 0 && m.living.size < LIVING_BUDGET) for (let i = 0; i < Math.min(need, 3); i++) addCourtier(m, realm, ruler);
}

/** Retire surplus single minor courtiers when the court exceeds ~15. */
export function retireSurplus(m: M, realm: Realm): void {
  const court = courtOf(m, realm.id);
  if (court.length <= COURT_SOFT_CAP) return;
  const councilIds = new Set<Id>(Object.values(realm.council));
  const cands = court.filter(
    (c) =>
      c.id !== realm.rulerId &&
      c.rulerOf === null &&
      c.role !== 'heir' &&
      c.role !== 'consort' &&
      c.role !== 'commander' &&
      c.armyId === null &&
      !councilIds.has(c.id) &&
      c.spouseIds.length === 0 &&
      ageYears(m, c) >= ADULT_AGE &&
      c.childIds.every((k) => !m.living.has(k)),
  );
  if (!cands.length) return;
  const value = (c: Character): number =>
    c.skills.diplomacy + c.skills.martial + c.skills.stewardship + c.skills.intrigue + c.skills.learning;
  cands.sort((a, b) => value(a) - value(b) || a.id - b.id);
  retire(m, cands[0]);
}

function retire(m: M, c: Character): void {
  addBio(m, c.id, 'Leaves court to seek a life elsewhere.');
  c.ext.wander = 0;
  c.scheme = null;
  moveToRealm(m, c.id, null);
}

/** Yearly per-wanderer: find service in a court of their culture, or fade from the records. */
export function wandererYear(m: M, c: Character): void {
  const { world, rng } = m;
  const options: Realm[] = [];
  for (const r of world.realms.values()) {
    if (r.destroyedTick !== null || r.cultureId !== c.cultureId || r.rulerId === null) continue;
    options.push(r);
  }
  rng.shuffle(options);
  for (const r of options.slice(0, 4)) {
    if (courtOf(m, r.id).length < 11 && rng.chance(0.6)) {
      moveToRealm(m, c.id, r.id);
      addBio(m, c.id, `Takes service at the court of ${r.name}.`);
      return;
    }
  }
  c.ext.wander = ((c.ext.wander as number | undefined) ?? 0) + 1;
  if ((c.ext.wander as number) >= 3 && rng.chance(0.5)) {
    addBio(m, c.id, 'Is lost to history.');
    m.api.kill(c.id, 'unknown');
  }
}

// ---------------------------------------------------------------------------
// council and commander
// ---------------------------------------------------------------------------

const SEATS: [string, 'martial' | 'stewardship' | 'diplomacy' | 'intrigue' | 'learning'][] = [
  ['marshal', 'martial'],
  ['steward', 'stewardship'],
  ['chancellor', 'diplomacy'],
  ['spymaster', 'intrigue'],
  ['priest', 'learning'],
];

const maleLaw = (g: string): boolean => g === 'male_only' || g === 'male_preference';

export function appointCouncil(m: M, realmId: Id): Record<string, Id> {
  const realm = realmOf(m, realmId);
  if (!realm) return {};
  const ruler = getLiving(m, realm.rulerId);
  const adults = courtOf(m, realmId).filter((c) => c.id !== realm.rulerId && ageYears(m, c) >= ADULT_AGE && c.role !== 'wanderer');
  const old = { ...realm.council };
  const next: Record<string, Id> = {};
  const used = new Set<Id>();
  for (const [seat, skill] of SEATS) {
    let best: Character | null = null;
    let bestScore = -1e9;
    for (const c of adults) {
      if (used.has(c.id)) continue;
      if (seat === 'marshal' && c.sex === 'f' && maleLaw(realm.genderLaw)) continue;
      if (seat === 'priest' && c.religionId !== realm.religionId) continue;
      let sc = c.skills[skill];
      if (seat === 'priest') sc += c.piety / 25 + (c.traits.includes('zealous') ? 2 : 0) + (c.traits.includes('mystic') ? 2 : 0);
      if (seat === 'marshal') sc += c.skills.prowess * 0.3;
      if (old[seat] === c.id) sc += 2.5;
      if (c.role === 'consort') sc -= 2;
      if (ruler) sc += clamp(opinion(m, ruler.id, c.id) / 30, -2, 2);
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    if (best) {
      next[seat] = best.id;
      used.add(best.id);
    }
  }
  // roles
  for (const seat in old) {
    const c = getChar(m, old[seat]);
    if (c && !used.has(c.id) && (c.role === 'councillor' || c.role === 'priest')) c.role = 'courtier';
  }
  for (const seat in next) {
    const c = getChar(m, next[seat]);
    if (c) setRoleSoft(c, seat === 'priest' ? 'priest' : 'councillor');
  }
  for (const k of Object.keys(realm.council)) delete realm.council[k];
  Object.assign(realm.council, next);
  delete st(m).councilDirty[realmId];
  return realm.council;
}

export function pickCommander(m: M, realmId: Id): Id | null {
  const realm = realmOf(m, realmId);
  if (!realm) return null;
  const court = courtOf(m, realmId);
  const ruler = getLiving(m, realm.rulerId);
  let best: Character | null = null;
  let bestScore = -1e9;
  for (const c of court) {
    if (c.armyId !== null) continue;
    const age = ageYears(m, c);
    if (age < ADULT_AGE || age > 62) continue;
    if (c.sex === 'f' && maleLaw(realm.genderLaw)) continue;
    const isRuler = c.id === realm.rulerId;
    if (isRuler && !(c.traits.includes('brave') || c.traits.includes('strategist'))) continue;
    if (c.traits.includes('maimed') || c.traits.includes('ill')) continue;
    let sc = c.skills.martial + c.skills.prowess * 0.4;
    if (c.traits.includes('brave')) sc += 2;
    if (c.traits.includes('craven')) sc -= 4;
    if (c.role === 'heir') sc -= 3;
    if (isRuler) sc -= 1;
    if (ruler && !isRuler) sc += clamp(opinion(m, ruler.id, c.id) / 40, -1.5, 1.5);
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  if (!best) {
    if (m.living.size >= LIVING_BUDGET + 100) return null;
    best = makeNoble(m, realm, {
      sex: realm.genderLaw === 'female_only' ? 'f' : 'm',
      age: m.rng.int(22, 44),
      role: 'commander',
      bonus: { martial: 4, prowess: 2 },
      traits: m.rng.chance(0.5) ? ['strategist'] : undefined,
    });
    addBio(m, best.id, `Is raised to command the armies of ${realm.name}.`);
  }
  if (best.role !== 'ruler' && best.role !== 'heir' && best.role !== 'consort') best.role = 'commander';
  return best.id;
}

/** Mark the first in line (in court) as heir under hereditary laws. */
export function refreshHeir(m: M, realm: Realm): void {
  const ruler = getLiving(m, realm.rulerId);
  const court = courtOf(m, realm.id);
  if (!ruler) return;
  let heirId: Id | null = null;
  if (realm.succession !== 'open' && realm.succession !== 'elective' && realm.succession !== 'theocratic') {
    const list = heirs(m, ruler.id, realm.succession, realm.genderLaw);
    for (const id of list) {
      const c = m.world.characters.get(id);
      if (c && c.realmId === realm.id) {
        heirId = id;
        break;
      }
    }
  }
  for (const c of court) {
    if (c.id === heirId) {
      if (c.role !== 'ruler') c.role = 'heir';
    } else if (c.role === 'heir') c.role = 'courtier';
    else if (c.role === 'consort' && !ruler.spouseIds.includes(c.id)) c.role = 'courtier';
    else if (ruler.spouseIds.includes(c.id) && softRole(c) && c.role !== 'councillor' && c.role !== 'priest') c.role = 'consort';
  }
}

// ---------------------------------------------------------------------------
// marriage
// ---------------------------------------------------------------------------

export function maxSpouses(m: M, c: Character): number {
  const r = m.world.religions.get(c.religionId);
  const doc = r?.doctrines?.marriage;
  const ruling = c.rulerOf !== null;
  if (doc === 'polygamy') return ruling ? 3 : 2;
  if (doc === 'concubinage') return ruling ? 2 : 1;
  return 1;
}

function decideMover(m: M, a: Character, b: Character): { mover: Character; dest: Id } | null {
  if (a.realmId === b.realmId) return null;
  const aRuler = a.rulerOf !== null;
  const bRuler = b.rulerOf !== null;
  if (aRuler && bRuler) return null;
  if (aRuler) return a.realmId === null ? null : { mover: b, dest: a.realmId };
  if (bRuler) return b.realmId === null ? null : { mover: a, dest: b.realmId };
  if (a.realmId === null) return b.realmId === null ? null : { mover: a, dest: b.realmId };
  if (b.realmId === null) return { mover: b, dest: a.realmId };
  const ra = m.world.realms.get(a.realmId);
  const rb = m.world.realms.get(b.realmId);
  const rankA = ra?.rank ?? 0;
  const rankB = rb?.rank ?? 0;
  const lawRealm = rankA >= rankB ? ra : rb;
  const law = lawRealm?.genderLaw ?? m.world.cultures.get(a.cultureId)?.genderLaw ?? 'male_preference';
  let mover: Character;
  const woman = a.sex === 'f' ? a : b;
  const man = a.sex === 'f' ? b : a;
  if (law === 'male_only' || law === 'male_preference') mover = woman;
  else if (law === 'female_only' || law === 'female_preference') mover = man;
  else mover = rankA === rankB ? woman : rankA < rankB ? a : b;
  // an heir does not leave his own court for a lesser match
  if (mover.role === 'heir') mover = mover === a ? b : a;
  const stay = mover === a ? b : a;
  if (stay.realmId === null) return null;
  return { mover, dest: stay.realmId };
}

export function marry(m: M, aId: Id, bId: Id): boolean {
  const a = getLiving(m, aId);
  const b = getLiving(m, bId);
  if (!a || !b || a.id === b.id) return false;
  if (a.sex === b.sex) return false;
  if (a.spouseIds.includes(b.id)) return false;
  if (a.spouseIds.length >= maxSpouses(m, a) || b.spouseIds.length >= maxSpouses(m, b)) return false;
  if (closeKin(m, a, b)) return false;
  a.spouseIds.push(b.id);
  b.spouseIds.push(a.id);
  const mv = decideMover(m, a, b);
  if (mv) moveToRealm(m, mv.mover.id, mv.dest);
  // consort role
  for (const [x, y] of [[a, b], [b, a]] as [Character, Character][]) {
    if (x.rulerOf !== null && softRole(y)) y.role = 'consort';
  }
  addOpinion(m, a.id, b.id, 12);
  addOpinion(m, b.id, a.id, 12);
  addBio(m, a.id, `Marries ${b.name}.`);
  addBio(m, b.id, `Marries ${a.name}.`);
  st(m).stats.married++;
  invalidateCourts(m);
  m.ctx.events.emit('characterMarried', { aId: a.id, bId: b.id });
  return true;
}

const isRoyalOf = (m: M, c: Character, ruler: Character | undefined): boolean =>
  c.rulerOf !== null ||
  c.role === 'heir' ||
  (!!ruler && (isParentOf(ruler, c) || areSiblings(ruler, c) || isParentOf(c, ruler)));

function foreignCandidates(m: M, c: Character, realm: Realm): { b: Character; score: number }[] {
  const { world, ctx } = m;
  const out: { b: Character; score: number }[] = [];
  const age = ageYears(m, c);
  const realms = neighbours(m, realm.id);
  for (const rid of realms) {
    const r2 = realmOf(m, rid);
    if (!r2) continue;
    const ruler2 = getLiving(m, r2.rulerId);
    if (!ruler2) continue;
    let realmScore = 0;
    const rel = realm.relations[rid];
    if (rel) {
      if (rel.alliance) realmScore += 4;
      if (rel.rivalry) realmScore -= 6;
      realmScore += clamp(rel.opinion / 25, -4, 4);
    }
    let atWar: unknown = false;
    try {
      atWar = ctx.api.military.areAtWar(realm.id, rid);
    } catch {
      atWar = false;
    }
    if (atWar === true) continue;
    for (const b of courtOf(m, rid)) {
      if (b.sex === c.sex || b.spouseIds.length >= maxSpouses(m, b)) continue;
      if (b.spouseIds.length > 0 && b.rulerOf === null) continue;
      if (c.rulerOf !== null && b.rulerOf !== null) continue;
      if (!isRoyalOf(m, b, ruler2)) continue;
      const bAge = ageYears(m, b);
      if (bAge < ADULT_AGE || bAge > 55) continue;
      const gap = Math.abs(bAge - age);
      if (gap > 14) continue;
      if (closeKin(m, c, b)) continue;
      const h1 = ctx.api.religion.hostility(c.religionId, b.religionId);
      const h2 = ctx.api.religion.hostility(b.religionId, c.religionId);
      const h = Math.max(typeof h1 === 'number' ? h1 : 0, typeof h2 === 'number' ? h2 : 0);
      if (h > 0.55) continue;
      if (b.dynastyId !== null && b.dynastyId === c.dynastyId) continue;
      let score = 10 - gap * 0.5 - h * 14 + realmScore - Math.abs(realm.rank - r2.rank) * 2;
      score += clamp((opinion(m, c.id, b.id) + opinion(m, b.id, c.id)) / 20, -5, 5);
      if (b.traits.includes('comely')) score += 1.5;
      if (c.sex === 'm' ? bAge > 40 : false) score -= 2;
      if (b.sex === 'f' && bAge > 38) score -= 3; // fertility matters for dynastic matches
      out.push({ b, score });
    }
  }
  void world;
  return out;
}

export function yearlyMarriage(m: M, c: Character): void {
  const { rng } = m;
  if (c.deathTick !== null || c.realmId === null) return;
  const age = ageYears(m, c);
  if (age < ADULT_AGE || age > 60 || c.role === 'wanderer') return;
  const realm = realmOf(m, c.realmId);
  if (!realm) return;
  const spouses = c.spouseIds.length;
  const max = maxSpouses(m, c);
  if (spouses >= 1) {
    if (!(c.rulerOf !== null && spouses < max && age < 55 && rng.chance(0.08))) return;
  }
  const ruler = getLiving(m, realm.rulerId);
  const royal = isRoyalOf(m, c, ruler);
  if (c.sex === 'f' && age > 45 && rng.chance(0.8)) return;
  const p = royal ? 0.5 : 0.28;
  if (!rng.chance(spouses === 0 && age > 40 ? p * 0.4 : p)) return;

  if (royal) {
    const cands = foreignCandidates(m, c, realm).filter((x) => x.score > -4);
    if (cands.length && rng.chance(0.75)) {
      cands.sort((x, y) => y.score - x.score);
      const top = cands.slice(0, 3);
      const pick = rng.weighted(top, top.map((x) => Math.exp(x.score / 4)));
      if (pick && marry(m, c.id, pick.b.id)) return;
    }
  }
  // a local noble
  if (spouses >= 1) return;
  if (courtOf(m, realm.id).length >= COURT_SOFT_CAP && !royal) return;
  if (m.living.size >= LIVING_BUDGET) return;
  const sex: Sex = c.sex === 'm' ? 'f' : 'm';
  const noble = makeNoble(m, realm, {
    sex,
    age: clamp(age + rng.int(-6, 4), ADULT_AGE, 50),
    cultureId: c.cultureId,
    religionId: c.religionId,
  });
  noble.realmId = realm.id;
  if (!marry(m, c.id, noble.id)) {
    // cannot marry (e.g. kin, doctrine): leave them as a courtier, they will drift away
    m.api.kill(noble.id, 'unknown');
  }
}

// ---------------------------------------------------------------------------
// realm-level monthly upkeep
// ---------------------------------------------------------------------------

export function realmMonthly(m: M, realm: Realm): void {
  const ruler = getLiving(m, realm.rulerId);
  if (!ruler) return;
  ensureHousehold(m, realm);
  const s = st(m);
  let bad = !!s.councilDirty[realm.id];
  if (!bad) {
    const seats = Object.keys(realm.council);
    if (seats.length < 3) bad = true;
    for (const seat of seats) {
      const c = m.world.characters.get(realm.council[seat]);
      if (!c || c.deathTick !== null || c.realmId !== realm.id) bad = true;
    }
  }
  if (bad) appointCouncil(m, realm.id);
  retireSurplus(m, realm);
  if ((Math.floor(m.world.tick / 30) + realm.id) % 3 === 0) refreshHeir(m, realm);
}

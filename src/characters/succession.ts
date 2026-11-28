// Succession: ordered heirs under each law, honouring the gender law.

import type { GenderLaw, Id, SuccessionLaw, Character } from '../core/types';
import { ADULT_AGE, ageYears, getChar } from './core';
import { courtOf } from './court';
import type { M } from './state';

function sexOk(c: Character, g: GenderLaw): boolean {
  if (g === 'male_only') return c.sex === 'm';
  if (g === 'female_only') return c.sex === 'f';
  return true;
}
const strictSex = (g: GenderLaw): boolean => g === 'male_only' || g === 'female_only';
function sexRank(c: Character, g: GenderLaw): number {
  if (g === 'male_preference') return c.sex === 'm' ? 0 : 1;
  if (g === 'female_preference') return c.sex === 'f' ? 0 : 1;
  return 0;
}

/** BFS distance through parent/child edges. */
function kinDistances(m: M, h: Character, maxDepth: number): Map<Id, number> {
  const dist = new Map<Id, number>([[h.id, 0]]);
  let frontier: Character[] = [h];
  for (let d = 1; d <= maxDepth && frontier.length; d++) {
    const next: Character[] = [];
    for (const c of frontier) {
      const nb: (Id | null)[] = [c.fatherId, c.motherId, ...c.childIds];
      for (const id of nb) {
        if (id === null || dist.has(id)) continue;
        const n = getChar(m, id);
        if (!n) continue;
        dist.set(id, d);
        next.push(n);
      }
    }
    frontier = next;
  }
  return dist;
}

export function heirs(m: M, characterId: Id, law: SuccessionLaw, genderLaw: GenderLaw): Id[] {
  const h = getChar(m, characterId);
  if (!h) return [];
  const rid = h.rulerOf ?? h.realmId;
  const eligible = (c: Character): boolean =>
    c.deathTick === null && c.id !== h.id && sexOk(c, genderLaw) && (c.rulerOf === null || c.rulerOf === h.rulerOf);
  const adultEligible = (c: Character): boolean => eligible(c) && ageYears(m, c) >= ADULT_AGE;
  const bySex = (a: Character, b: Character): number => sexRank(a, genderLaw) - sexRank(b, genderLaw);

  const kids = (p: Character, youngestFirst: boolean): Character[] => {
    const list: Character[] = [];
    for (const id of p.childIds) {
      const k = getChar(m, id);
      if (k) list.push(k);
    }
    list.sort((a, b) => bySex(a, b) || (youngestFirst ? b.birthTick - a.birthTick : a.birthTick - b.birthTick) || a.id - b.id);
    return list;
  };

  const lineOrder = (p: Character, out: Id[], seen: Set<Id>, youngestFirst: boolean, depth = 0): void => {
    if (depth > 8) return;
    for (const k of kids(p, youngestFirst)) {
      if (seen.has(k.id)) continue;
      seen.add(k.id);
      if (strictSex(genderLaw) && !sexOk(k, genderLaw)) continue;
      if (eligible(k)) out.push(k.id);
      lineOrder(k, out, seen, youngestFirst, depth + 1);
    }
  };

  const dynastyMembers = (): Character[] => {
    const out: Character[] = [];
    const dyn = h.dynastyId !== null ? m.world.dynasties.get(h.dynastyId) : undefined;
    if (dyn) {
      for (const id of dyn.memberIds) {
        if (!m.living.has(id)) continue;
        const c = m.world.characters.get(id);
        if (c) out.push(c);
      }
    }
    return out;
  };

  const hereditary = (youngestFirst: boolean): Id[] => {
    const out: Id[] = [];
    const seen = new Set<Id>([h.id]);
    lineOrder(h, out, seen, youngestFirst);
    // siblings and their lines, then uncles ..., walking up the tree
    let anc: Character[] = [h];
    for (let depth = 0; depth < 4; depth++) {
      const parents: Character[] = [];
      for (const c of anc) {
        for (const pid of [c.fatherId, c.motherId]) {
          const p = getChar(m, pid);
          if (p && !parents.includes(p)) parents.push(p);
        }
      }
      if (!parents.length) break;
      for (const p of parents) {
        lineOrder(p, out, seen, youngestFirst);
        if (!seen.has(p.id)) {
          seen.add(p.id);
          if (eligible(p)) out.push(p.id);
        }
      }
      anc = parents;
    }
    // remaining dynasts by closeness
    const dist = kinDistances(m, h, 8);
    const rest = dynastyMembers().filter((c) => !seen.has(c.id) && eligible(c));
    rest.sort((a, b) => (dist.get(a.id) ?? 99) - (dist.get(b.id) ?? 99) || bySex(a, b) || a.birthTick - b.birthTick);
    for (const c of rest) out.push(c.id);
    return out;
  };

  const realm = rid !== null ? m.world.realms.get(rid) : undefined;
  const court = realm ? courtOf(m, realm.id) : [];
  const councilIds = new Set<Id>(realm ? Object.values(realm.council) : []);

  switch (law) {
    case 'primogeniture':
      return hereditary(false);
    case 'ultimogeniture':
      return hereditary(true);
    case 'partition': {
      const children = kids(h, false).filter(eligible);
      return children.length ? children.map((c) => c.id) : hereditary(false);
    }
    case 'seniority': {
      const pool = dynastyMembers().filter(adultEligible);
      pool.sort((a, b) => bySex(a, b) || a.birthTick - b.birthTick || a.id - b.id);
      const out = pool.map((c) => c.id);
      for (const id of hereditary(false)) if (!out.includes(id)) out.push(id);
      return out;
    }
    case 'tanistry': {
      const dist = kinDistances(m, h, 6);
      const pool = dynastyMembers().filter(adultEligible);
      pool.sort((a, b) => (dist.get(a.id) ?? 99) - (dist.get(b.id) ?? 99) || bySex(a, b) || a.birthTick - b.birthTick);
      return pool.map((c) => c.id);
    }
    case 'strongest': {
      const pool = new Map<Id, Character>();
      for (const c of dynastyMembers()) if (adultEligible(c)) pool.set(c.id, c);
      for (const c of court) if (adultEligible(c) && (c.armyId !== null || c.role === 'commander' || councilIds.has(c.id))) pool.set(c.id, c);
      return [...pool.values()]
        .sort((a, b) => b.skills.martial + b.skills.prowess - (a.skills.martial + a.skills.prowess) || a.id - b.id)
        .map((c) => c.id);
    }
    case 'elective': {
      const pool = new Map<Id, Character>();
      for (const c of dynastyMembers()) if (adultEligible(c)) pool.set(c.id, c);
      for (const c of court) if (adultEligible(c) && (councilIds.has(c.id) || c.role === 'commander' || c.role === 'heir')) pool.set(c.id, c);
      const score = (c: Character): number => c.skills.diplomacy + c.skills.stewardship + c.skills.martial + c.prestige / 50;
      return [...pool.values()].sort((a, b) => score(b) - score(a) || a.id - b.id).map((c) => c.id);
    }
    case 'theocratic': {
      let pool = court.filter(
        (c) => adultEligible(c) && (c.role === 'priest' || c.role === 'prophet' || c.id === realm?.council.priest),
      );
      if (!pool.length) pool = court.filter((c) => adultEligible(c) && (c.traits.includes('zealous') || c.traits.includes('mystic') || c.traits.includes('saintly')));
      if (!pool.length) pool = court.filter((c) => adultEligible(c) && councilIds.has(c.id));
      return pool.sort((a, b) => b.piety + b.skills.learning * 4 - (a.piety + a.skills.learning * 4) || a.id - b.id).map((c) => c.id);
    }
    case 'open':
    default: {
      const pool = new Map<Id, Character>();
      for (const c of court) {
        if (adultEligible(c) && (councilIds.has(c.id) || c.role === 'commander' || c.role === 'heir' || c.dynastyId === h.dynastyId)) pool.set(c.id, c);
      }
      return [...pool.values()].sort((a, b) => b.prestige - a.prestige || a.id - b.id).map((c) => c.id);
    }
  }
}

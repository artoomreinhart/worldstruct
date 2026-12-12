// Character creation, traits, skills, personality, death, names.

import type { CreateCharacterOpts } from '../core/api';
import { DAYS_PER_YEAR } from '../core/constants';
import type {
  Character,
  CharacterRole,
  DeathCause,
  Dynasty,
  Id,
  Modifier,
  Personality,
  Sex,
  Skills,
} from '../core/types';
import { addMod, ageOf, clamp, yearOf } from '../core/util';
import { DEATH_TEXT, fallbackDynastyName, fallbackName, makeMotto, roman } from './names';
import { finalEpithet } from './events';
import { trackLiving, untrackLiving, invalidateCourts, realmOf, st, type M } from './state';
import {
  CONGENITAL_IDS,
  EDUCATION_IDS,
  PERSONALITY_GROUPS,
  TRAITS,
  ZERO_PERSONALITY,
  educationFor,
  traitDef,
} from './traits';

export const SKILL_KEYS = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning', 'prowess'] as const;
export const ADULT_AGE = 16;

export const getChar = (m: M, id: Id | null | undefined): Character | undefined =>
  id === null || id === undefined ? undefined : m.world.characters.get(id);

export const getLiving = (m: M, id: Id | null | undefined): Character | undefined => {
  const c = getChar(m, id);
  return c && c.deathTick === null ? c : undefined;
};

export const ageYears = (m: M, c: Character): number => ageOf(m.world, c);
export const hasTrait = (c: Character, t: string): boolean => c.traits.includes(t);

// ---------------------------------------------------------------------------
// kinship helpers
// ---------------------------------------------------------------------------

export function isParentOf(p: Character, child: Character): boolean {
  return child.fatherId === p.id || child.motherId === p.id;
}
export function areSiblings(a: Character, b: Character): boolean {
  if (a.id === b.id) return false;
  return (a.fatherId !== null && a.fatherId === b.fatherId) || (a.motherId !== null && a.motherId === b.motherId);
}
export function areFullSiblings(a: Character, b: Character): boolean {
  return a.id !== b.id && a.fatherId !== null && a.fatherId === b.fatherId && a.motherId !== null && a.motherId === b.motherId;
}
/** Parent, child or sibling (marriage taboo). Grandparent/grandchild/uncle also barred. */
export function closeKin(m: M, a: Character, b: Character): boolean {
  if (isParentOf(a, b) || isParentOf(b, a) || areSiblings(a, b)) return true;
  for (const pid of [b.fatherId, b.motherId]) {
    const p = getChar(m, pid);
    if (p && (isParentOf(a, p) || areSiblings(a, p))) return true; // a is grandparent/uncle of b
  }
  for (const pid of [a.fatherId, a.motherId]) {
    const p = getChar(m, pid);
    if (p && (isParentOf(b, p) || areSiblings(b, p))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// skills / health / fertility derived from traits
// ---------------------------------------------------------------------------

const maturity = (age: number): number => (age >= ADULT_AGE ? 1 : 0.45 + (0.55 * Math.max(0, age)) / ADULT_AGE);

function traitSkillDelta(traits: string[], key: keyof Skills): number {
  let d = 0;
  for (const t of traits) d += TRAITS[t]?.skills?.[key] ?? 0;
  return d;
}

/** Recompute c.skills / c.fertility from stored bases + traits + age. */
export function recalc(m: M, c: Character): void {
  const age = ageYears(m, c);
  let base = c.ext.base as Skills | undefined;
  if (!base) {
    base = { ...c.skills };
    for (const k of SKILL_KEYS) base[k] -= traitSkillDelta(c.traits, k);
    c.ext.base = base;
  }
  const mat = maturity(age);
  for (const k of SKILL_KEYS) c.skills[k] = clamp(Math.round(base[k] * mat + traitSkillDelta(c.traits, k)), 0, 20);
  let bf = c.ext.baseFert as number | undefined;
  if (bf === undefined) {
    bf = c.fertility;
    for (const t of c.traits) bf -= TRAITS[t]?.fertility ?? 0;
    c.ext.baseFert = bf;
  }
  let f = bf;
  for (const t of c.traits) f += TRAITS[t]?.fertility ?? 0;
  c.fertility = clamp(f, 0, 1);
}

/** Target health from traits (drifts toward it monthly). */
export function healthTarget(c: Character): number {
  let h = 8;
  for (const t of c.traits) h += TRAITS[t]?.health ?? 0;
  return h;
}

// ---------------------------------------------------------------------------
// traits
// ---------------------------------------------------------------------------

export function giveTrait(m: M, c: Character, trait: string): boolean {
  if (c.traits.includes(trait)) return false;
  const d = traitDef(trait);
  if (d) {
    for (const o of d.opposites) {
      const i = c.traits.indexOf(o);
      if (i >= 0) c.traits.splice(i, 1);
    }
    if (d.group === 'education') c.traits = c.traits.filter((t) => TRAITS[t]?.group !== 'education');
  }
  c.traits.push(trait);
  recalc(m, c);
  return true;
}

export function addTrait(m: M, id: Id, trait: string): void {
  const c = getChar(m, id);
  if (!c) return;
  giveTrait(m, c, trait);
}

export function removeTrait(m: M, id: Id, trait: string): void {
  const c = getChar(m, id);
  if (!c) return;
  const i = c.traits.indexOf(trait);
  if (i < 0) return;
  c.traits.splice(i, 1);
  recalc(m, c);
}

export function personality(m: M, id: Id): Personality {
  const c = getChar(m, id);
  if (!c) return { ...ZERO_PERSONALITY };
  return personalityOf(m, c);
}

export function personalityOf(m: M, c: Character): Personality {
  const sig = c.traits.join(',');
  const hit = m.persCache.get(c.id);
  if (hit && hit.sig === sig) return { ...hit.p };
  const p: Personality = { ...ZERO_PERSONALITY };
  for (const t of c.traits) {
    const ax = TRAITS[t]?.axes;
    if (!ax) continue;
    for (const k in ax) p[k as keyof Personality] += ax[k as keyof Personality] ?? 0;
  }
  for (const k in p) p[k as keyof Personality] = clamp(p[k as keyof Personality], -1, 1);
  m.persCache.set(c.id, { sig, p });
  return { ...p };
}

const CULTURE_BIAS: Record<string, [string, number]> = {
  brave: ['militarism', 1], craven: ['militarism', -1], zealous: ['piety', 1], cynical: ['piety', -1],
  greedy: ['mercantilism', 1], generous: ['collectivism', 0.5], gregarious: ['collectivism', 1], shy: ['collectivism', -1],
  arrogant: ['hierarchy', 0.6], humble: ['hierarchy', -0.6], vengeful: ['xenophobia', 0.5], content: ['tradition', 0.5],
};

export function pickPersonality(m: M, have: string[], count: number, cultureId: Id, inherit: string[]): string[] {
  const { rng } = m;
  const culture = m.world.cultures.get(cultureId);
  const groups = rng.shuffle(PERSONALITY_GROUPS.slice());
  const out: string[] = [];
  const cur = have.slice();
  for (const g of groups) {
    if (out.length >= count) break;
    if (g.some((t) => cur.includes(t))) continue;
    const opts = g.filter((t) => {
      const d = TRAITS[t];
      return d && !d.opposites.some((o) => cur.includes(o) && !g.includes(o));
    });
    if (!opts.length) continue;
    const weights = opts.map((t) => {
      let w = TRAITS[t].weight ?? 1;
      const b = CULTURE_BIAS[t];
      if (b && culture) w *= clamp(1 + 0.5 * b[1] * ((culture.values as any)?.[b[0]] ?? 0), 0.3, 1.8);
      if (inherit.includes(t)) w *= 3;
      return w;
    });
    const pick = rng.weighted(opts, weights);
    if (pick) {
      out.push(pick);
      cur.push(pick);
    }
  }
  return out;
}

/** Add personality traits until the character has `target`, respecting opposites. */
export function developPersonality(m: M, c: Character, target: number): void {
  const have = c.traits.filter((t) => TRAITS[t]?.group === 'personality');
  if (have.length >= target) return;
  const inherit = (c.ext.inherit as string[] | undefined) ?? [];
  const add = pickPersonality(m, c.traits, target - have.length, c.cultureId, inherit);
  for (const t of add) giveTrait(m, c, t);
}

export function giveEducation(m: M, c: Character): void {
  if (c.traits.some((t) => TRAITS[t]?.group === 'education')) return;
  const { rng } = m;
  const edu = rng.chance(0.65) ? educationFor(c.skills) : rng.pick(EDUCATION_IDS);
  giveTrait(m, c, edu);
}

// ---------------------------------------------------------------------------
// creation
// ---------------------------------------------------------------------------

const femaleLed = (law: string | undefined): boolean => law === 'female_only' || law === 'female_preference';

export function createCharacter(m: M, opts: CreateCharacterOpts): Character {
  const { world, rng, ctx } = m;
  const father = getChar(m, opts.fatherId);
  const mother = getChar(m, opts.motherId);
  const sex: Sex = opts.sex ?? (rng.chance(0.5) ? 'm' : 'f');
  const age = Math.max(0, opts.age ?? 18 + Math.floor(rng.next() * rng.next() * 30) + rng.int(0, 6));
  const id = ctx.newId();

  let name = opts.name;
  if (!name) {
    try {
      name = ctx.api.culture.personName(opts.cultureId, sex);
    } catch {
      name = undefined;
    }
    if (!name) name = fallbackName(rng, sex);
  }

  const realmId =
    opts.realmId !== undefined ? opts.realmId : mother ? mother.realmId : father ? father.realmId : null;

  // dynasty: explicit, else the father's (or mother's under female-led law)
  let dynastyId: Id | null = opts.dynastyId !== undefined ? opts.dynastyId : null;
  if (opts.dynastyId === undefined && (father || mother)) {
    const law = realmOf(m, realmId)?.genderLaw ?? world.cultures.get(opts.cultureId)?.genderLaw;
    const first = femaleLed(law) ? mother : father;
    const second = femaleLed(law) ? father : mother;
    dynastyId = first?.dynastyId ?? second?.dynastyId ?? null;
  }

  // base skills (with a pull toward the parents' bases)
  const base = {} as Skills;
  const par = [father, mother].filter((p): p is Character => !!p);
  for (const k of SKILL_KEYS) {
    let roll = 5 + rng.gauss() * 2.3 + (opts.skillBonus?.[k] ?? 0);
    if (par.length) {
      const avg = par.reduce((s, p) => s + ((p.ext.base as Skills | undefined)?.[k] ?? p.skills[k]), 0) / par.length;
      roll = roll * 0.65 + avg * 0.35;
    }
    base[k] = clamp(roll, 0, 17);
  }

  const baseFert = clamp(0.45 + rng.next() * 0.45, 0, 1);
  const c: Character = {
    id,
    name,
    epithet: '',
    sex,
    birthTick: 0,
    deathTick: null,
    deathCause: null,
    dynastyId,
    fatherId: father ? father.id : null,
    motherId: mother ? mother.id : null,
    spouseIds: [],
    childIds: [],
    cultureId: opts.cultureId,
    religionId: opts.religionId,
    traits: [],
    skills: { ...base },
    health: 8,
    fertility: baseFert,
    piety: 0,
    prestige: 0,
    stress: rng.int(0, 15),
    realmId,
    rulerOf: null,
    role: opts.role ?? 'courtier',
    armyId: null,
    relations: {},
    claims: [],
    scheme: null,
    mods: [],
    bio: [],
    portraitSeed: rng.int(0, 0x7fffffff),
    favorite: false,
    ext: { base, baseFert, age: Math.floor(age) },
  };
  c.birthTick = world.tick - Math.round(age * DAYS_PER_YEAR) - (Number.isInteger(age) && age > 0 ? rng.int(0, DAYS_PER_YEAR - 1) : 0);
  if (age === 0) c.birthTick = world.tick;

  // traits: explicit, then congenital, then personality/education by age
  const parentTraits = new Set<string>();
  for (const p of par) for (const t of p.traits) parentTraits.add(t);
  for (const t of opts.traits ?? []) if (!c.traits.includes(t)) c.traits.push(t);
  let congenital = c.traits.filter((t) => TRAITS[t]?.group === 'congenital').length;
  rng.shuffle(CONGENITAL_IDS.slice()).forEach((t) => {
    if (congenital >= 2 || c.traits.includes(t)) return;
    const d = TRAITS[t];
    if (d.opposites.some((o) => c.traits.includes(o))) return;
    let p = d.spawn ?? 0;
    for (const pr of par) if (pr.traits.includes(t)) p += d.heritable ?? 0.3;
    if (p > 0 && rng.chance(p)) {
      c.traits.push(t);
      congenital++;
    }
  });
  const inherit: string[] = [];
  for (const p of par) for (const t of p.traits) if (TRAITS[t]?.group === 'personality' && rng.chance(0.4)) inherit.push(t);
  c.ext.inherit = inherit;
  const targetP = rng.int(3, 5);
  c.ext.targetP = targetP;
  const wantP = age >= ADULT_AGE ? targetP : age < 5 ? 0 : age < 10 ? 1 : age < 15 ? 2 : 3;
  recalc(m, c);
  const existingP = c.traits.filter((t) => TRAITS[t]?.group === 'personality').length;
  if (existingP < wantP) developPersonality(m, c, wantP);
  if (age >= ADULT_AGE && rng.chance(0.92)) giveEducation(m, c);
  recalc(m, c);

  const p = personalityOf(m, c);
  c.piety = Math.round(clamp(15 + p.zeal * 25 + rng.int(0, 15), 0, 100));
  c.prestige = age >= ADULT_AGE ? rng.int(0, 20) : 0;
  c.health = clamp(healthTarget(c) + rng.range(-0.8, 0.4), 2, 10);
  if (age >= 16 && p.ambition > 0.4) c.prestige += 5;

  // register
  world.characters.set(id, c);
  trackLiving(m, id);
  m.seenSize = world.characters.size;
  if (dynastyId !== null) {
    const dyn = world.dynasties.get(dynastyId);
    if (dyn && !dyn.memberIds.includes(id)) dyn.memberIds.push(id);
  }
  for (const pr of par) if (!pr.childIds.includes(id)) pr.childIds.push(id);

  if (age === 0) {
    st(m).stats.born++;
    addBio(m, id, 'Is born.');
    ctx.events.emit('characterBorn', { characterId: id });
  }
  return c;
}

export function createDynasty(m: M, cultureId: Id, founderId: Id | null, name?: string): Dynasty {
  const { world, rng, ctx } = m;
  let n = name;
  if (!n) {
    try {
      n = ctx.api.culture.name(cultureId, 'dynasty');
    } catch {
      n = undefined;
    }
    if (!n) n = fallbackDynastyName(rng);
  }
  const d: Dynasty = {
    id: ctx.newId(),
    name: n,
    founderId,
    cultureId,
    foundedTick: world.tick,
    renown: 10,
    memberIds: [],
    heraldrySeed: rng.int(0, 0x7fffffff),
    motto: makeMotto(rng),
  };
  world.dynasties.set(d.id, d);
  const f = getChar(m, founderId);
  if (f) {
    if (f.dynastyId === null) f.dynastyId = d.id;
    if (f.dynastyId === d.id && !d.memberIds.includes(f.id)) d.memberIds.push(f.id);
  }
  return d;
}

/** A noble house of the culture used for generated local nobles (bounded pool per culture). */
export function houseFor(m: M, cultureId: Id): Id {
  const s = st(m);
  let pool = s.houses[cultureId];
  if (!pool) pool = s.houses[cultureId] = [];
  pool = pool.filter((d) => m.world.dynasties.has(d));
  s.houses[cultureId] = pool;
  if (pool.length < 4 || (pool.length < 10 && m.rng.chance(0.1))) {
    const d = createDynasty(m, cultureId, null);
    pool.push(d.id);
    return d.id;
  }
  return m.rng.pick(pool);
}

// ---------------------------------------------------------------------------
// bio / opinions / modifiers
// ---------------------------------------------------------------------------

export function addBio(m: M, id: Id, text: string): void {
  const c = getChar(m, id);
  if (!c) return;
  c.bio.push({ tick: m.world.tick, text });
  if (c.bio.length > 30) c.bio.splice(1, c.bio.length - 30); // keep the birth line
}

export function addModifier(m: M, id: Id, mod: Modifier): void {
  const c = getChar(m, id);
  if (c) addMod(c.mods, mod);
}

export function addOpinion(m: M, aId: Id, bId: Id, delta: number): void {
  const a = getChar(m, aId);
  if (!a || aId === bId || !m.world.characters.has(bId)) return;
  let r = a.relations[bId];
  if (!r) {
    r = a.relations[bId] = { opinion: 0, kind: 'none' };
    m.relationKeys.delete(a);
  }
  r.opinion = clamp(r.opinion + delta, -100, 100);
  m.opCache.delete(aId * 67108864 + bId);
}

export function setKind(m: M, aId: Id, bId: Id, kind: 'none' | 'friend' | 'rival' | 'lover' | 'nemesis'): void {
  const a = getChar(m, aId);
  if (!a || !m.world.characters.has(bId)) return;
  let r = a.relations[bId];
  if (!r) {
    r = a.relations[bId] = { opinion: 0, kind: 'none' };
    m.relationKeys.delete(a);
  }
  r.kind = kind;
  m.opCache.delete(aId * 67108864 + bId);
}

// ---------------------------------------------------------------------------
// movement between courts
// ---------------------------------------------------------------------------

export function moveToRealm(m: M, id: Id, realmId: Id | null): void {
  const c = getLiving(m, id);
  if (!c) return;
  if (c.rulerOf !== null && c.rulerOf !== realmId) return; // rulers do not leave their thrones
  if (c.realmId === realmId) return;
  const old = c.realmId;
  detach(m, c, old);
  c.realmId = realmId;
  if (c.role !== 'ruler' && c.role !== 'prophet') c.role = realmId === null ? 'wanderer' : 'courtier';
  for (const cid of c.childIds) {
    const k = getLiving(m, cid);
    if (k && k.realmId === old && ageYears(m, k) < ADULT_AGE && k.rulerOf === null) {
      detach(m, k, old);
      k.realmId = realmId;
      k.role = realmId === null ? 'wanderer' : 'courtier';
    }
  }
  invalidateCourts(m);
}

function detach(m: M, c: Character, realmId: Id | null): void {
  c.armyId = null;
  const r = realmId === null ? undefined : m.world.realms.get(realmId);
  if (!r) return;
  for (const seat in r.council) {
    if (r.council[seat] === c.id) {
      delete r.council[seat];
      st(m).councilDirty[r.id] = true;
    }
  }
}

// ---------------------------------------------------------------------------
// reigns and names
// ---------------------------------------------------------------------------

interface Reign {
  realmId: Id;
  title: string;
  numeral: number;
  start: number;
}

/** Register `c` as the current ruler of a realm (history for regnal numerals). */
export function recordReign(m: M, realmId: Id, c: Character): void {
  const s = st(m);
  let hist = s.rulerHistory[realmId];
  if (!hist) hist = s.rulerHistory[realmId] = [];
  const existing = c.ext.reign as Reign | undefined;
  if (existing && existing.realmId === realmId && hist.length && hist[hist.length - 1].id === c.id) return;
  if (!hist.length || hist[hist.length - 1].id !== c.id) hist.push({ id: c.id, name: c.name });
  if (hist.length > 60) hist.splice(0, hist.length - 60);
  const earlier = new Set<number>();
  for (const h of hist) if (h.name === c.name && h.id !== c.id) earlier.add(h.id);
  let title = '';
  try {
    title = m.ctx.api.politics.rulerTitle(realmId, c.sex) ?? '';
  } catch {
    title = '';
  }
  c.ext.reign = { realmId, title, numeral: earlier.size + 1, start: m.world.tick } as Reign;
  c.ext.ruled = true;
}

export function fullName(m: M, id: Id): string {
  const c = getChar(m, id);
  if (!c) return 'Unknown';
  let reign = c.ext.reign as Reign | undefined;
  if (c.rulerOf !== null && (!reign || reign.realmId !== c.rulerOf)) {
    recordReign(m, c.rulerOf, c);
    reign = c.ext.reign as Reign | undefined;
  }
  const epi = c.epithet ? ` ${c.epithet}` : '';
  if (reign && (c.rulerOf !== null || reign.title)) {
    let title = reign.title;
    if (c.rulerOf !== null) {
      try {
        const t = m.ctx.api.politics.rulerTitle(c.rulerOf, c.sex);
        if (t) title = reign.title = t;
      } catch {
        /* keep stored title */
      }
    }
    if (!title) title = c.sex === 'f' ? 'Lady' : 'Lord';
    return `${title} ${c.name}${reign.numeral > 1 ? ' ' + roman(reign.numeral) : ''}${epi}`;
  }
  const dyn = c.dynastyId !== null ? m.world.dynasties.get(c.dynastyId) : undefined;
  return `${c.name}${dyn ? ' ' + dyn.name : ''}${epi}`;
}

// ---------------------------------------------------------------------------
// death
// ---------------------------------------------------------------------------

export function kill(m: M, id: Id, cause: DeathCause, killerId: Id | null = null): void {
  const { world } = m;
  const c = world.characters.get(id);
  if (!c || c.deathTick !== null) return;
  // a final epithet for rulers who earned one, assigned before the books close
  try {
    finalEpithet(m, c);
  } catch {
    /* cosmetic */
  }
  c.deathTick = world.tick;
  c.deathCause = cause;
  c.armyId = null;
  c.scheme = null;
  delete c.ext.preg;
  untrackLiving(m, id);
  const age = ageYears(m, c);
  addBio(m, id, `${DEATH_TEXT[cause] ?? 'dies'} at the age of ${age}`.replace(/^./, (ch) => ch.toUpperCase()) + '.');
  const s = st(m);
  s.stats.died++;
  s.deadQueue.push(id, world.tick + 80 * DAYS_PER_YEAR);

  // widow the spouses (the dead keep their own list for the family tree)
  for (const sid of c.spouseIds) {
    const sp = world.characters.get(sid);
    if (!sp) continue;
    const i = sp.spouseIds.indexOf(id);
    if (i >= 0) sp.spouseIds.splice(i, 1);
    if (sp.deathTick === null) {
      addBio(m, sid, `Is widowed by the death of ${c.name}.`);
      sp.stress = clamp(sp.stress + 15, 0, 100);
      if (sp.role === 'consort') sp.role = 'courtier';
    }
  }
  // grieving kin and vengeance
  const kin: Id[] = [...c.childIds, ...c.spouseIds];
  if (c.fatherId !== null) kin.push(c.fatherId);
  if (c.motherId !== null) kin.push(c.motherId);
  for (const kid of kin) {
    const k = world.characters.get(kid);
    if (!k || k.deathTick !== null) continue;
    k.stress = clamp(k.stress + 6, 0, 100);
    if (killerId !== null && killerId !== kid && (cause === 'murder' || cause === 'execution' || cause === 'duel')) {
      addOpinion(m, kid, killerId, -55);
      if (kid !== killerId && k.relations[killerId] && (c.childIds.includes(kid) || c.spouseIds.includes(kid) || isParentOf(k, c))) {
        k.relations[killerId].kind = 'nemesis';
      }
    }
  }
  if (killerId !== null && (cause === 'murder' || cause === 'execution' || cause === 'duel' || cause === 'battle')) {
    const killer = world.characters.get(killerId);
    if (killer && killer.deathTick === null && cause !== 'execution') addBio(m, killerId, `Slays ${c.name}.`);
  }
  // stale council seat -> recheck next month
  const r = c.realmId !== null ? world.realms.get(c.realmId) : undefined;
  if (r) {
    for (const seat in r.council) if (r.council[seat] === id) s.councilDirty[r.id] = true;
  }
  m.ctx.events.emit('characterDied', { characterId: id, cause, killerId });
}

// Ageing, health, illness, death, pregnancy and birth. Each living character is processed once a month.

import { DAYS_PER_MONTH } from '../core/constants';
import type { Character, DeathCause, Id } from '../core/types';
import { clamp, modSum, pruneMods } from '../core/util';
import {
  ADULT_AGE,
  addBio,
  ageYears,
  createCharacter,
  developPersonality,
  getChar,
  getLiving,
  giveEducation,
  giveTrait,
  healthTarget,
  recalc,
} from './core';
import { courtOf, COURT_SOFT_CAP, LIVING_BUDGET } from './court';
import { realmOf, type M } from './state';
import { TRAITS } from './traits';

/** Annual mortality hazard by age before health/trait modifiers (tuned for adult life expectancy ~60). */
export function baseHazard(age: number): number {
  if (age < 1) return 0.07;
  if (age < 5) return 0.025;
  if (age < ADULT_AGE) return 0.007;
  return 0.004 + 0.003 * Math.exp(0.078 * (age - 30));
}

function lifeMultiplier(m: M, c: Character): number {
  let life = 1;
  for (const t of c.traits) life += TRAITS[t]?.life ?? 0;
  life = Math.max(0.3, life);
  return Math.exp((7.5 - c.health) * 0.22) * life * Math.max(0.2, 1 + modSum(c.mods, 'mortality', m.world.tick));
}

function plagueOf(m: M, c: Character): number {
  if (c.realmId === null) return 0;
  const realm = m.world.realms.get(c.realmId);
  if (!realm) return 0;
  const cap = m.world.settlements.get(realm.capitalId);
  const pl = cap?.plague;
  return pl && pl.untilTick > m.world.tick ? pl.severity : 0;
}

function pickCause(m: M, c: Character, age: number): DeathCause {
  if (c.traits.includes('ill')) return 'illness';
  return age >= 55 && m.rng.chance(0.75) ? 'old_age' : 'illness';
}

/** Returns true if the character died this month. */
function mortality(m: M, c: Character, age: number): boolean {
  const { rng } = m;
  const monthly = (annual: number): number => 1 - Math.pow(1 - clamp(annual, 0, 0.95), 1 / 12);
  const plague = plagueOf(m, c);
  if (plague > 0 && rng.chance(plague * 0.05 * (1 + clamp((8 - c.health) / 10, 0, 1)))) {
    m.api.kill(c.id, 'plague');
    return true;
  }
  if (c.health <= 0.3) {
    m.api.kill(c.id, pickCause(m, c, age));
    return true;
  }
  if (rng.chance(monthly(baseHazard(age) * lifeMultiplier(m, c)))) {
    m.api.kill(c.id, pickCause(m, c, age));
    return true;
  }
  if (age >= ADULT_AGE) {
    const acc = 0.00015 * (c.traits.includes('drunkard') ? 3 : 1) * (c.traits.includes('wrathful') ? 1.5 : 1);
    if (rng.chance(acc)) {
      m.api.kill(c.id, 'accident');
      return true;
    }
  }
  return false;
}

export function onBirthday(m: M, c: Character, age: number): void {
  if (age <= ADULT_AGE) recalc(m, c);
  if (age < ADULT_AGE) {
    const wanted = age < 5 ? 0 : age < 10 ? 1 : age < 15 ? 2 : 3;
    developPersonality(m, c, wanted);
  } else if (age === ADULT_AGE) {
    developPersonality(m, c, (c.ext.targetP as number | undefined) ?? 4);
    giveEducation(m, c);
    c.prestige += 2;
    addBio(m, c.id, 'Comes of age.');
    recalc(m, c);
  }
}

export function monthlyChar(m: M, c: Character): void {
  const { world, rng } = m;
  const tick = world.tick;
  const age = ageYears(m, c);
  const last = c.ext.age as number | undefined;
  if (last === undefined) c.ext.age = age;
  else if (age > last) {
    c.ext.age = age;
    onBirthday(m, c, age);
  }
  if (c.mods.length) pruneMods(c.mods, tick);

  // birth
  const preg = c.ext.preg as { due: number; father: Id | null } | undefined;
  if (preg && tick >= preg.due) {
    giveBirth(m, c, preg);
    if (c.deathTick !== null) return;
  }

  // health drift
  let target = healthTarget(c) + modSum(c.mods, 'health', tick);
  if (age > 50) target -= (age - 50) * 0.07;
  if (c.stress > 70) target -= 0.8;
  c.health = clamp(c.health + (target - c.health) * 0.2 + rng.range(-0.25, 0.25), 0, 10);

  // illness and injuries
  if (c.traits.includes('ill')) {
    if (rng.chance(0.22 * clamp(c.health / 6, 0.3, 1.2))) {
      m.api.removeTrait(c.id, 'ill');
      if (age >= ADULT_AGE && rng.chance(0.5)) addBio(m, c.id, 'Recovers from a grave illness.');
    }
  } else if (rng.chance(0.006 * (1 + Math.max(0, age - 45) / 25) * (plagueOf(m, c) > 0 ? 6 : 1))) {
    m.api.addTrait(c.id, 'ill');
  }
  if (c.traits.includes('wounded') && rng.chance(0.2)) {
    m.api.removeTrait(c.id, 'wounded');
    const r = rng.next();
    if (r < 0.12) {
      m.api.addTrait(c.id, 'maimed');
      addBio(m, c.id, 'Is left maimed by an old wound.');
    } else if (r < 0.35) m.api.addTrait(c.id, 'scarred');
  }

  if (mortality(m, c, age)) return;

  // stress
  let base = 0;
  if (c.rulerOf !== null) base += 8;
  if (c.traits.includes('paranoid')) base += 6;
  if (c.traits.includes('wrathful')) base += 3;
  if (c.traits.includes('content')) base -= 4;
  if (c.traits.includes('calm')) base -= 3;
  if (c.traits.includes('ill') || c.traits.includes('wounded')) base += 5;
  c.stress = clamp(c.stress + (base - c.stress) * 0.05, 0, 100);
  if (c.stress >= 88 && age >= ADULT_AGE && rng.chance(0.03)) {
    if (rng.chance(0.4)) {
      m.api.addTrait(c.id, 'mad');
      addBio(m, c.id, 'Is driven to madness by strain.');
    } else if (!c.traits.includes('drunkard')) {
      m.api.addTrait(c.id, 'drunkard');
      addBio(m, c.id, 'Seeks refuge in drink.');
    }
    c.stress -= 25;
  }

  if (c.sex === 'f') tryConceive(m, c, age);
}

// ---------------------------------------------------------------------------
// pregnancy
// ---------------------------------------------------------------------------

function tryConceive(m: M, c: Character, age: number): void {
  const { rng, world } = m;
  if (m.living.size >= LIVING_BUDGET || c.ext.preg || age < ADULT_AGE || age > 44 || c.spouseIds.length === 0) return;
  if (world.tick - ((c.ext.lastBirth as number | undefined) ?? -1e9) < 18 * DAYS_PER_MONTH) return;
  let husband: Character | undefined;
  for (const id of c.spouseIds) {
    const spouse = getLiving(m, id);
    if (spouse?.sex === 'm') {
      husband = spouse;
      break;
    }
  }
  if (!husband) return;
  let livingKids = 0;
  for (const kid of c.childIds) {
    const k = world.characters.get(kid);
    if (k && k.deathTick === null && ageYears(m, k) < ADULT_AGE) livingKids++;
  }
  const limit = 4 + (c.traits.includes('fecund') ? 2 : 0);
  if (livingKids >= limit || c.childIds.length >= limit + 4) return;
  // pressure from court size and the global budget keeps the world bounded
  const room = clamp((LIVING_BUDGET - m.living.size) / 300, 0, 1);
  let courtF = 1;
  if (c.realmId !== null) {
    const n = courtOf(m, c.realmId).length;
    courtF = n <= 6 ? 1 : n >= COURT_SOFT_CAP ? 0 : 1 - (n - 6) / (COURT_SOFT_CAP - 6);
  }
  if (room * courtF <= 0) return;
  const ageF = age <= 30 ? 1 : Math.max(0, 1 - (age - 30) / 15);
  const fert = c.fertility + modSum(c.mods, 'fertility', world.tick);
  const p = 0.07 * fert * ageF * (0.5 + 0.5 * husband.fertility) * room * courtF;
  if (!rng.chance(p)) return;
  c.ext.preg = { due: world.tick + 9 * DAYS_PER_MONTH + rng.int(-10, 10), father: husband.id };
}

function giveBirth(m: M, mother: Character, preg: { due: number; father: Id | null }): void {
  const { rng, world } = m;
  delete mother.ext.preg;
  mother.ext.lastBirth = world.tick;
  const father = getChar(m, preg.father);
  const realm = realmOf(m, mother.realmId);
  const law = realm?.genderLaw ?? world.cultures.get(mother.cultureId)?.genderLaw;
  const mainParent = (law === 'female_only' || law === 'female_preference' ? mother : father ?? mother) ?? mother;
  const count = rng.chance(0.02) ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const baby = createCharacter(m, {
      cultureId: mainParent.cultureId,
      religionId: mainParent.religionId,
      age: 0,
      fatherId: father ? father.id : null,
      motherId: mother.id,
      realmId: mother.realmId,
    });
    addBio(m, mother.id, `Gives birth to ${baby.name}.`);
    if (father && father.deathTick === null) addBio(m, father.id, `Welcomes the birth of ${baby.name}.`);
  }
  const risk = 0.03 * (1 + clamp((6 - mother.health) / 3, 0, 2)) * (mother.traits.includes('blessed') ? 0.3 : 1);
  if (rng.chance(risk)) m.api.kill(mother.id, 'childbirth');
}

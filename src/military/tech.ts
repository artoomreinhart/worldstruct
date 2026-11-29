// Tech-age rules shared by the strategic layer and the tactical battles.

import { MAX_TECH_AGE, techAgeOfEra } from '../core/constants';
import type { Id, World } from '../core/types';
import { clamp } from '../core/util';

/** Damage multiplier per age of advantage in a battle (and the divisor per age of disadvantage). */
export const AGE_EDGE = 1.28;
/** How much more one soldier counts per tech age when armies are weighed against each other. */
export const AGE_POWER = 1.45;
/** Strategic marching speed per tech age: rail, lorries, transports. */
const MARCH = [1, 1.1, 1.25, 1.35, 1.45, 1.6];

const clampAge = (age: number): number => clamp(Math.floor(age || 0), 0, MAX_TECH_AGE);

export function realmAge(world: World, realmId: Id | null | undefined): number {
  const realm = realmId === null || realmId === undefined ? undefined : world.realms.get(realmId);
  const culture = realm ? world.cultures.get(realm.cultureId) : undefined;
  return techAgeOfEra(culture?.era ?? 0);
}

export const ageEdge = (attAge: number, tgtAge: number): number => (attAge === tgtAge ? 1 : Math.pow(AGE_EDGE, attAge - tgtAge));
export const agePower = (age: number): number => Math.pow(AGE_POWER, clampAge(age));
export const marchFactor = (age: number): number => MARCH[clampAge(age)];

/** What is left of a fortification's level against an attacker `attAge` facing walls of `defAge`. */
export const wallsAgainst = (fort: number, attAge: number, defAge: number): number => fort * Math.pow(0.72, Math.max(0, attAge - defAge));

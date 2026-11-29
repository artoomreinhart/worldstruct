// How the technological era of a settlement's people scales its economy. Eras 0..5 (pre-industrial)
// follow gentle linear steps; from the Industrial Age on, yields, housing, health and trade climb
// faster but along fixed tables, so late-era prosperity is large and still bounded.

import { MAX_ERA } from '../core/constants';

/** Multiplier on every field's, dock's and pasture's harvest. */
const FOOD = [1, 1.16, 1.32, 1.48, 1.64, 1.8, 2.15, 2.5, 2.85, 3.2, 3.6];
/** Multiplier on how many people each house shelters. */
const HOUSING = [1, 1.09, 1.18, 1.27, 1.36, 1.45, 1.75, 2.1, 2.45, 2.85, 3.3];
/** Multiplier on natural plague outbreaks (germ theory, then medicine). */
const PLAGUE = [1, 1, 1, 1, 1, 1, 0.55, 0.35, 0.22, 0.12, 0.07];
/** Extra tiles of reach for trade links over land (railways, motor roads, air freight). */
const REACH = [0, 0, 0, 0, 0, 0, 3, 5, 7, 8, 10];

const at = (table: number[], era: number): number => table[Math.max(0, Math.min(MAX_ERA, Math.floor(era) || 0))];

/** Machine ages entered: 0 up to the Renaissance, 1 Industrial .. 5 Stellar. */
export const modernity = (era: number): number => Math.max(0, Math.min(MAX_ERA, Math.floor(era) || 0) - 5);

export const foodEra = (era: number): number => at(FOOD, era);
export const housingEra = (era: number): number => at(HOUSING, era);
export const plagueEra = (era: number): number => at(PLAGUE, era);
export const tradeReachBonus = (era: number): number => at(REACH, era);
/** Share of a settlement's harvest that goes to market: ever fewer farmers feed ever more townsfolk. */
export const exportShare = (era: number): number => 0.3 + 0.035 * modernity(era);
/** How much harder big places pull on the regional food supply (the exponent on population). */
export const cityPull = (era: number): number => 1.2 + 0.07 * modernity(era);
/** Extra trade income per link. */
export const tradeEra = (era: number): number => 1 + 0.12 * modernity(era);
/** Taxable output per head. */
export const taxEra = (era: number): number => 1 + 0.08 * modernity(era);
/** Points of prosperity that come with living in a later age. */
export const prosperityEra = (era: number): number => 3 * modernity(era);
/** Share of the people who can be levied: industrial societies field professional armies, not mobs. */
export const levyShare = (era: number): number => 0.08 * (1 - 0.06 * modernity(era));
/** Level of development (0..100) an era supports before wealth, size and variety add to it. */
export const developmentEra = (era: number): number => (era <= 5 ? era * 12 : 60 + 8 * modernity(era));

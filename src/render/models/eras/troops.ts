// Armies, battlefield figures and projectiles for tech ages 1..5 (age 0 keeps the classic models in ../battle
// and ../movers). One file per age holds the eight unit figures; troopsProps has the fallen, standards and
// projectiles; troopsCamps the strategic-map armies and siege camps. What each role is in each age follows
// UNIT_NAMES in core/constants.
import type { ModelKind } from '../../contract';
import type { Gen } from '../kit';
import { INDUSTRIAL } from './troopsIndustrial';
import { MODERN } from './troopsModern';
import { INFORMATION } from './troopsInformation';
import { FUSION } from './troopsFusion';
import { STELLAR } from './troopsStellar';
import { PROP_GENS } from './troopsProps';
import { CAMP_GENS } from './troopsCamps';

const SETS = [INDUSTRIAL, MODERN, INFORMATION, FUSION, STELLAR];
type Slot = keyof typeof INDUSTRIAL;

const unit = (slot: Slot): Gen => (b, a) => SETS[Math.max(1, Math.min(SETS.length, a.age ?? 1)) - 1][slot](b, a.variant);

export const ERA_TROOP_GENS: Partial<Record<ModelKind, Gen>> = {
  soldier_infantry: unit('infantry'),
  soldier_spear: unit('spear'),
  soldier_archer: unit('archer'),
  soldier_skirmisher: unit('skirmisher'),
  soldier_cavalry: unit('cavalry'),
  soldier_horse_archer: unit('horseArcher'),
  soldier_guard: unit('guard'),
  soldier_general: unit('general'),
  ...PROP_GENS,
  ...CAMP_GENS,
};

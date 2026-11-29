// Regiment kind statistics and tuning constants of the tactical battle simulation.

import type { RegimentKind } from '../../core/types';

export interface KindStats {
  /** Walking speed, tiles per sub-step. */
  speed: number;
  /** Melee attack / defence per man (relative). */
  atk: number;
  def: number;
  /** Impact multiplier added on a charge (cavalry). */
  charge: number;
  /** Missile range (tiles), power and ammunition in volleys; range 0 = no missiles. */
  range: number;
  power: number;
  ammo: number;
  /** Multiplier on the army's morale for the regiment's starting morale. */
  morale: number;
  /** Morale below which the regiment routs. */
  breakAt: number;
  /** Damage reduction against frontal cavalry attacks and bonus damage dealt to them. */
  antiCav: number;
  /** How hard missiles hit this kind (armour/spread). */
  armour: number;
  /** Relative regiment size (men) when an army is split. */
  size: number;
  /** Frontage multiplier (loose formations are wider). */
  spread: number;
  /** Formation depth multiplier. */
  depth: number;
  mounted: boolean;
  label: string;
}

export const KIND: Record<RegimentKind, KindStats> = {
  infantry: { speed: 0.2, atk: 1.0, def: 1.0, charge: 0, range: 0, power: 0, ammo: 0, morale: 1.0, breakAt: 20, antiCav: 0, armour: 0.9, size: 1.0, spread: 1.0, depth: 1.0, mounted: false, label: 'Foot' },
  spearmen: { speed: 0.19, atk: 0.85, def: 1.05, charge: 0, range: 0, power: 0, ammo: 0, morale: 0.95, breakAt: 20, antiCav: 1.6, armour: 0.85, size: 1.05, spread: 1.0, depth: 1.15, mounted: false, label: 'Spears' },
  archers: { speed: 0.2, atk: 0.45, def: 0.55, charge: 0, range: 4.0, power: 1.0, ammo: 14, morale: 0.85, breakAt: 24, antiCav: 0, armour: 1.1, size: 0.9, spread: 1.15, depth: 0.8, mounted: false, label: 'Archers' },
  skirmishers: { speed: 0.3, atk: 0.55, def: 0.6, charge: 0, range: 1.9, power: 0.75, ammo: 8, morale: 0.8, breakAt: 26, antiCav: 0, armour: 1.15, size: 0.8, spread: 1.35, depth: 0.7, mounted: false, label: 'Skirmishers' },
  cavalry: { speed: 0.45, atk: 1.15, def: 0.9, charge: 1.9, range: 0, power: 0, ammo: 0, morale: 1.0, breakAt: 20, antiCav: 0, armour: 0.8, size: 0.85, spread: 1.15, depth: 1.1, mounted: true, label: 'Horse' },
  horse_archers: { speed: 0.5, atk: 0.6, def: 0.6, charge: 0, range: 3.2, power: 0.8, ammo: 12, morale: 0.85, breakAt: 28, antiCav: 0, armour: 1.0, size: 0.85, spread: 1.3, depth: 1.0, mounted: true, label: 'Horse Archers' },
  guard: { speed: 0.2, atk: 1.3, def: 1.3, charge: 0, range: 0, power: 0, ammo: 0, morale: 1.25, breakAt: 10, antiCav: 0.4, armour: 0.6, size: 0.7, spread: 0.95, depth: 1.0, mounted: false, label: 'Guard' },
};

export const KINDS = Object.keys(KIND) as RegimentKind[];

/** Tuning. All rates are per sub-step (BATTLE_STEPS_PER_DAY per day). */
export const T = {
  DEPLOY_STEPS: 4,
  /** Base melee kills per engaged man per step. */
  MELEE_BASE: 0.0085,
  /** Pursuit kills per pursuing man per step against a router in contact. */
  PURSUIT_BASE: 0.04,
  /** Missile hit chance base per arrow. */
  HIT_BASE: 0.052,
  LETHAL: 0.55,
  FLANK_DMG: 1.65,
  REAR_DMG: 2.3,
  FLANK_MORALE: 1.1,
  REAR_MORALE: 2.7,
  CONTACT_GAP: 0.3,
  /** Morale lost per percent of men lost in a step. */
  CASUALTY_MORALE: 2.1,
  /** Ranged ages: kills per man per step with a weapon of power 1 at close range in the open. */
  FIRE_BASE: 0.009,
  /** Steps without moving after which foot of a ranged age count as dug in, and the fire that still gets through. */
  DIG_IN_STEPS: 5,
  DUG_IN: 0.8,
  /** Morale a regiment of a ranged age recovers per step while it is only being shot at. */
  FIRE_DISCIPLINE: 0.12,
  /** Below this morale an enemy invites the finishing assault. */
  ASSAULT_MORALE: 42,
  /** Volleys kept for the renderer when most of the field is shooting. */
  VOLLEYS_KEPT_FIRE: 32,
  /** Hard cap on field battle length in steps (25 days). */
  MAX_STEPS: 150,
  /** Hard cap on an assault in steps (12 days). */
  MAX_ASSAULT_STEPS: 72,
  /** Steps the winner pursues after the other side is decided. */
  PURSUIT_STEPS: 14,
  MIN_DECIDE_STEP: 12,
  /** Days a finished battle stays in world.battles. */
  KEEP_DAYS: 4,
  MAX_REGIMENTS: 40,
  VOLLEYS_KEPT: 16,
};

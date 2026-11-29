// What each regiment role is in each tech age: stats, weapons and what they are good against.
// Age 0 is the classic KIND table unchanged; later ages are built from it.

import { MAX_TECH_AGE, type ProjectileKind } from '../../core/constants';
import type { Regiment, RegimentKind } from '../../core/types';
import { KIND, KINDS, type KindStats } from './stats';

/** What a regiment counts as when something aims at it. */
export type TargetClass = 'soft' | 'cav' | 'armour' | 'air';
export type Mobility = 'foot' | 'mounted' | 'hover' | 'walker' | 'air';
export type Versus = Record<TargetClass, number>;

export interface UnitStats extends KindStats {
  cls: TargetClass;
  mobility: Mobility;
  /** Missile effectiveness against each target class. */
  vs: Versus;
  /** Close-combat effectiveness against each target class. */
  meleeVs: Versus;
  proj: ProjectileKind;
  /** Steps between volleys. */
  interval: number;
  /** Morale shock of one salvo on the regiment hit (artillery); neighbours within `splash` tiles feel it too. */
  shock: number;
  splash: number;
  /** Accuracy while on the move; 0 = must halt to shoot. */
  moveFire: number;
  /** Missiles drawn per man in a volley. */
  perMan: number;
}

const vs = (soft: number, cav: number, armour: number, air: number): Versus => ({ soft, cav, armour, air });

/** Muscle-powered weapons barely scratch armour plate and struggle to hit anything that flies. */
const OLD_FIRE = vs(1, 1, 0.15, 0.3);
const OLD_MELEE = vs(1, 1, 0.35, 1);

function classic(kind: RegimentKind): UnitStats {
  const k = KIND[kind];
  return {
    ...k,
    cls: k.mounted ? 'cav' : 'soft',
    mobility: k.mounted ? 'mounted' : 'foot',
    vs: OLD_FIRE,
    meleeVs: kind === 'spearmen' ? vs(1, 1, 0.55, 1) : OLD_MELEE,
    proj: 'arrow',
    interval: 2,
    shock: 0,
    splash: 0,
    moveFire: 0,
    perMan: 1,
  };
}

/** One role's entry in a later age; anything absent keeps the role's classic value. */
type Row = Partial<UnitStats> & { range: number; power: number; ammo: number; proj: ProjectileKind; vs: Versus };

const SMALL_ARMS = vs(1, 1, 0.18, 0.35);
const ASSAULT_FOOT = vs(1, 1, 0.3, 1);
const ASSAULT_AT = vs(1, 1.2, 1.6, 1);
const ARTILLERY = vs(1.1, 0.85, 0.5, 0.1);

/** Line infantry: the bulk of the fire line, and the ones who finish with an assault. */
const line = (range: number, proj: ProjectileKind, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 0.92, ammo: 40, vs: SMALL_ARMS, meleeVs: ASSAULT_FOOT, atk: 1.05, def: 1.05, armour: 0.9, moveFire: 0.45, ...extra,
});
/** The anti-mounted line. */
const anti = (range: number, proj: ProjectileKind, against: Versus, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 0.9, ammo: 36, vs: against, meleeVs: ASSAULT_AT, atk: 0.85, def: 1.05, antiCav: 1.6, armour: 0.9, moveFire: 0.3, ...extra,
});
/** Long-range support: slow, fragile, shakes whatever it lands on. */
const guns = (range: number, proj: ProjectileKind, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 1.1, ammo: 26, vs: ARTILLERY, meleeVs: vs(1, 1, 0.3, 1), atk: 0.35, def: 0.45, armour: 1.1, speed: 0.15,
  interval: 3, shock: 2.2, splash: 1.5, moveFire: 0, morale: 0.85, ...extra,
});
/** Loose-order harassers: hard to hit, light punch. */
const loose = (range: number, proj: ProjectileKind, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 0.8, ammo: 34, vs: vs(1.1, 0.9, 0.15, 0.3), meleeVs: vs(1, 1, 0.25, 1), armour: 0.7, moveFire: 0.5, ...extra,
});
/** The shock arm: dragoons, then tanks and walkers that shrug off small arms. */
const shockArm = (range: number, proj: ProjectileKind, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 0.8, ammo: 32, vs: vs(0.9, 1.1, 1.0, 0.2), meleeVs: vs(1.1, 1.15, 1.0, 1), cls: 'armour', mobility: 'mounted',
  atk: 1.3, def: 1.3, charge: 1.7, armour: 0.85, moveFire: 0.8, speed: 0.38, morale: 1.1, breakAt: 18, size: 0.8, ...extra,
});
/** Fast shooters: armoured cars, then fliers that ignore the ground and cannot be pinned in melee. */
const fast = (range: number, proj: ProjectileKind, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 0.8, ammo: 28, vs: vs(1, 1.05, 0.75, 0.7), meleeVs: vs(1, 1, 0.4, 1), cls: 'air', mobility: 'air',
  armour: 0.85, moveFire: 0.85, speed: 0.58, size: 0.6, ...extra,
});
/** Household and special forces: tough, steady, well armed. */
const elite = (range: number, proj: ProjectileKind, extra: Partial<Row> = {}): Row => ({
  range, proj, power: 1.1, ammo: 40, vs: vs(1.05, 1.05, 0.45, 0.5), meleeVs: vs(1, 1, 0.55, 1), atk: 1.35, def: 1.35, armour: 0.65,
  moveFire: 0.55, ...extra,
});

/** Rows for ages 1..5 (Industrial, Modern, Information, Fusion, Stellar). */
const LATER: Record<RegimentKind, Row[]> = {
  infantry: [
    line(2.3, 'bullet'),
    line(2.7, 'bullet'),
    line(2.9, 'bullet', { speed: 0.25, armour: 0.82 }),
    line(3.1, 'laser', { speed: 0.26, armour: 0.78, vs: vs(1, 1, 0.3, 0.45) }),
    line(3.3, 'plasma', { speed: 0.26, armour: 0.76, vs: vs(1, 1, 0.32, 0.5) }),
  ],
  spearmen: [
    // grenadiers: short reach, brutal against horse and light vehicles
    anti(1.8, 'shell', vs(1.15, 1.7, 1.1, 0.2), { power: 1.15, ammo: 30 }),
    anti(3.0, 'bullet', vs(1.15, 2.2, 1.7, 1.5), { power: 0.95, ammo: 44 }),
    anti(3.3, 'rocket', vs(0.75, 1.9, 2.4, 1.7), { interval: 3 }),
    anti(3.7, 'laser', vs(0.85, 1.9, 2.4, 1.5)),
    anti(3.0, 'plasma', vs(0.95, 1.9, 2.3, 1.3), { power: 1.0, atk: 1.0 }),
  ],
  archers: [
    guns(5.6, 'shell', { shock: 1.8 }),
    guns(6.8, 'shell'),
    guns(7.2, 'rocket', { splash: 1.7 }),
    guns(7.6, 'plasma', { shock: 2.4 }),
    guns(8.0, 'plasma', { shock: 2.5, splash: 1.7 }),
  ],
  skirmishers: [
    loose(3.0, 'bullet'),
    loose(4.2, 'bullet', { power: 0.75 }),
    loose(4.4, 'rocket', { vs: vs(1, 1, 0.8, 0.8), interval: 3 }),
    loose(3.8, 'laser', { vs: vs(1, 1, 0.65, 0.95), mobility: 'air', cls: 'air', speed: 0.42, armour: 0.8, size: 0.6 }),
    loose(2.8, 'plasma', { vs: vs(1.15, 1.05, 0.8, 0.7), mobility: 'air', cls: 'air', speed: 0.4, armour: 0.65, size: 0.65, power: 0.95 }),
  ],
  cavalry: [
    // dragoons are still horsemen: soft, fast, carbines on the way in
    shockArm(1.5, 'bullet', { power: 0.6, cls: 'cav', vs: vs(1, 1, 0.2, 0.2), meleeVs: ASSAULT_FOOT, atk: 1.2, def: 0.95, armour: 0.95, speed: 0.45, breakAt: 20, morale: 1.0, size: 0.85 }),
    shockArm(2.6, 'shell'),
    shockArm(3.0, 'shell', { speed: 0.4 }),
    shockArm(3.2, 'laser', { mobility: 'hover', speed: 0.46 }),
    shockArm(3.4, 'plasma', { mobility: 'walker', speed: 0.34, armour: 0.8, def: 1.4 }),
  ],
  horse_archers: [
    fast(2.2, 'bullet', { cls: 'cav', mobility: 'mounted', speed: 0.48, vs: vs(1, 1, 0.3, 0.3), size: 0.75 }),
    fast(2.8, 'bullet'),
    fast(3.2, 'rocket'),
    fast(3.2, 'laser', { speed: 0.62 }),
    fast(3.5, 'laser', { speed: 0.66, vs: vs(0.95, 1.05, 0.8, 1.25) }),
  ],
  guard: [
    elite(2.3, 'bullet'),
    elite(2.7, 'bullet'),
    elite(2.9, 'bullet', { speed: 0.25 }),
    elite(3.1, 'laser', { cls: 'armour', mobility: 'walker', speed: 0.28, vs: vs(1.05, 1.1, 0.85, 0.55), meleeVs: vs(1.1, 1.1, 0.9, 1) }),
    elite(3.2, 'plasma', { speed: 0.27, vs: vs(1.1, 1.1, 0.8, 0.7), meleeVs: vs(1, 1, 0.85, 1), armour: 0.6 }),
  ],
};

function later(kind: RegimentKind, age: number): UnitStats {
  const base = classic(kind);
  const row = LATER[kind][age - 1];
  const air = row.mobility === 'air';
  return {
    ...base,
    cls: 'soft',
    mobility: 'foot',
    interval: 2,
    shock: 0,
    splash: 0,
    ...row,
    // formations loosen as firepower grows
    spread: base.spread * (1 + 0.04 * age),
    mounted: row.mobility ? row.mobility === 'mounted' || row.mobility === 'hover' || air : false,
    perMan: row.proj === 'shell' ? 0.2 : row.proj === 'rocket' ? 0.3 : row.proj === 'plasma' ? 0.6 : 1,
  };
}

const TABLE: Record<RegimentKind, UnitStats>[] = Array.from({ length: MAX_TECH_AGE + 1 }, (_, age) => {
  const out = {} as Record<RegimentKind, UnitStats>;
  for (const kind of KINDS) out[kind] = age === 0 ? classic(kind) : later(kind, age);
  return out;
});

export const unitStats = (kind: RegimentKind, age = 0): UnitStats => TABLE[age < 0 ? 0 : age > MAX_TECH_AGE ? MAX_TECH_AGE : age][kind];
/** Stats of a regiment on the field (hot path: its age was clamped when it was raised). */
export const statsOf = (r: Regiment): UnitStats => TABLE[r.age || 0][r.kind];

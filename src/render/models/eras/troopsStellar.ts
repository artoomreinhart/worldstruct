// Tech age 5, Stellar (far future): Void Legionnaires, Plasma Lancers, Singularity Batteries, Nanite Swarms,
// Titan Walkers, Starfighters, the Ascended Guard and a floating throne. Obsidian and gold with violet light
// and big fields of realm colour: shields, carapaces, wings, standards.
import type { VoxelBuilder } from '../builder';
import { mulberry } from '../builder';
import { GOLD, muzzle, shadow, STARWHITE, tinted, VIOLET, VOID, VOID_L, PINK, type TroopGen } from './troopsParts';

const NOVA = 0xffd8ff, AURA = 0x9ce8ff;

function voidLegs(b: VoxelBuilder, p: number): void {
  const f = p === 1 ? 1 : 0;
  b.box(-1 + f, 0, -1, 2, 1, 1, VOID);
  b.box(-1 - f, 0, 0, 2, 1, 1, VOID);
}

/** Obsidian armour, gold gorget and a helm with a burning visor. */
function voidBody(b: VoxelBuilder): void {
  b.box(-1, 1, -1, 2, 2, 2, VOID_L);
  b.decal('px', 1, -1, 2.4, 2, 0.6, GOLD);
  b.box(-1, 3, -1, 2, 1, 2, VOID);
  b.decal('px', 1, -1, 3.25, 2, 0.5, VIOLET);
}

/** Void Legionnaires: tall hard-light shields and transverse crests, a legion among the stars. */
const legionnaire: TroopGen = (b, p) => {
  voidLegs(b, p);
  voidBody(b);
  tinted(b, -1, 4, -2, 1, 2, 4); // transverse crest (as wide as the figure gets)
  b.box(0, 4, -1, 1, 1, 2, GOLD);
  tinted(b, -2, 1, -1, 1, 2, 2); // cloak
  // shield on the left, rimmed with light
  tinted(b, 0, 1, -2, 2, 3, 1);
  b.box(0, 4, -2, 2, 1, 1, VIOLET);
  b.box(0, 0, -2, 2, 1, 1, VIOLET);
  b.decal('nz', -2, 0.5, 2, 1, 1, STARWHITE);
  const y = p === 2 ? 2 : 1;
  b.box(0, y, 1, 3, 1, 1, VOID);
  b.box(3, y, 1, 1, 1, 1, VIOLET);
  if (p === 2) muzzle(b, 4, y, 1, STARWHITE, PINK);
};

/** Plasma Lancers: a long lance ending in a blade of contained plasma. */
const lancer: TroopGen = (b, p) => {
  voidLegs(b, p);
  voidBody(b);
  tinted(b, -1, 2, -2, 2, 2, 1); // pauldrons
  tinted(b, -1, 2, 1, 2, 2, 1);
  tinted(b, -1, 4, -1, 2, 1, 2);
  b.box(-2, 4, 0, 1, 2, 1, GOLD);
  tinted(b, -2, 1, -1, 1, 3, 2);
  if (p === 2) {
    b.box(-3, 2, 2, 8, 1, 1, GOLD);
    b.box(5, 2, 2, 2, 1, 1, PINK);
    b.box(7, 2, 2, 1, 1, 1, STARWHITE);
    b.box(5, 3, 2, 1, 1, 1, PINK);
    b.box(5, 1, 2, 1, 1, 1, PINK);
    b.box(5, 2, 3, 1, 1, 1, PINK);
  } else {
    b.box(1, 0, 2, 1, 7, 1, GOLD);
    b.box(1, 7, 2, 1, 2, 1, PINK);
    b.box(1, 9, 2, 1, 1, 1, STARWHITE);
  }
};

/** Singularity Batteries: a ring emitter holding a captive black star. */
const singularity: TroopGen = (b, p) => {
  const glow = p === 2 ? STARWHITE : VIOLET;
  // base
  b.box(-6, 0, -3, 9, 1, 6, VOID);
  tinted(b, -6, 1, -4, 7, 2, 2);
  tinted(b, -6, 1, 2, 7, 2, 2);
  b.box(-5, 1, -2, 4, 2, 4, VOID_L);
  b.decal('py', 3, -4, -1, 2, 2, VIOLET);
  b.box(-1, 1, -1, 3, 2, 2, VOID_L); // yoke
  // the ring, standing in the y/z plane
  tinted(b, 1, 3, -3, 2, 1, 6);
  tinted(b, 1, 10, -3, 2, 1, 6);
  tinted(b, 1, 4, -5, 2, 6, 2);
  tinted(b, 1, 4, 3, 2, 6, 2);
  b.box(1, 11, -1, 2, 1, 2, GOLD);
  b.box(1, 4, -2, 1, 1, 4, glow);
  b.box(1, 9, -2, 1, 1, 4, glow);
  b.box(1, 5, -3, 1, 4, 1, glow);
  b.box(1, 5, 2, 1, 4, 1, glow);
  // the singularity itself
  b.box(2, 6, -1, 2, 2, 2, 0x04020a);
  const halo = p === 2 ? NOVA : p === 1 ? AURA : PINK; // the accretion light cycles as the engine is hauled along
  b.box(2, 8, -1, 1, 1, 2, halo);
  b.box(2, 5, -1, 1, 1, 2, halo);
  if (p === 2) {
    b.box(4, 6, -1, 3, 2, 2, NOVA);
    b.box(7, 6, -1, 1, 2, 2, VIOLET);
    b.box(4, 8, -2, 1, 1, 1, STARWHITE);
    b.box(4, 5, 1, 1, 1, 1, STARWHITE);
  }
};

/** Nanite Swarms: a boiling cloud of motes, mostly in the realm colour. */
const nanites: TroopGen = (b, p) => {
  const rnd = mulberry(91 + p * 57);
  const used = new Set<string>();
  shadow(b, -2, -1, 4, 3);
  let n = 0;
  for (let tries = 0; n < 17 && tries < 200; tries++) {
    const x = Math.floor(rnd() * 7) - 3 + (p === 2 ? 2 : 0);
    const y = 1 + Math.floor(rnd() * 6);
    const z = Math.floor(rnd() * 7) - 3;
    const key = `${x},${y},${z}`;
    if (used.has(key)) continue;
    used.add(key);
    if (n % 3 === 2) b.box(x, y, z, 1, 1, 1, n % 2 ? AURA : p === 2 ? STARWHITE : VIOLET);
    else tinted(b, x, y, z, 1, 1, 1);
    n++;
  }
  if (p === 2) {
    // a spear of motes lashing forward
    tinted(b, 6, 3, 0, 1, 1, 1);
    b.box(7, 3, 0, 1, 1, 1, STARWHITE);
  }
};

/** Titan Walkers: god-machines that tower over everything else on the field. */
const titan: TroopGen = (b, p) => {
  const f = p === 1 ? 2 : 0;
  for (const [z, dx] of [[-5, f], [2, -f]] as const) {
    b.box(-3 + dx, 0, z, 6, 1, 3, VOID); // foot
    b.box(3 + dx, 0, z + 1, 1, 1, 1, GOLD); // toe
    b.box(-2 + dx, 1, z, 3, 4, 3, VOID_L); // greave
    tinted(b, 1 + dx, 2, z, 1, 3, 3); // shin plate
    b.box(-2, 5, z, 3, 3, 3, VOID);
    b.decal(z < 0 ? 'nz' : 'pz', z < 0 ? z : z + 3, -1, 6, 1, 1, VIOLET);
  }
  b.box(-3, 8, -4, 5, 2, 8, VOID_L); // pelvis
  tinted(b, -4, 10, -4, 7, 4, 8); // carapace
  b.box(3, 11, -2, 1, 2, 4, VOID);
  b.decal('px', 4, -1, 11.2, 2, 1.6, p === 2 ? STARWHITE : PINK); // heart
  b.box(-5, 10, -3, 1, 4, 6, VOID);
  b.box(-6, 12, -2, 1, 2, 1, VIOLET); // vents
  b.box(-6, 12, 1, 1, 2, 1, VIOLET);
  // head
  b.box(0, 14, -1, 3, 2, 2, VOID_L);
  b.decal('px', 3, -1, 14.8, 2, 0.6, VIOLET);
  tinted(b, -1, 16, -1, 3, 1, 2);
  b.box(-1, 17, 0, 1, 2, 1, GOLD);
  // shoulder cannons
  for (const z of [-7, 4]) {
    tinted(b, -3, 13, z, 5, 2, 3);
    b.box(-3, 15, z, 4, 1, 3, GOLD);
    b.box(-2, 11, z + 1, 4, 2, 1, VOID);
    b.box(2, 11, z + 1, p === 2 ? 4 : 5, 1, 1, VOID_L);
    b.box(p === 2 ? 6 : 7, 11, z + 1, 1, 1, 1, VIOLET);
    if (p === 2) muzzle(b, 6, 12, z + 1, STARWHITE, PINK);
  }
};

/** Starfighters: delta-winged craft riding high above the lines. */
const starfighter: TroopGen = (b, p) => {
  const y = p === 1 ? 11 : 10;
  shadow(b, -4, -1, 9, 2);
  shadow(b, -4, -3, 2, 6);
  b.box(-4, y, -1, 9, 2, 2, VOID_L);
  b.box(5, y, -1, 2, 1, 2, VOID_L);
  b.box(7, y, -1, 1, 1, 1, STARWHITE);
  b.box(1, y + 2, -1, 3, 1, 2, AURA); // canopy
  // delta wings
  tinted(b, -1, y, -3, 3, 1, 2);
  tinted(b, -3, y, -5, 3, 1, 2);
  tinted(b, -5, y, -7, 3, 1, 2);
  tinted(b, -1, y, 1, 3, 1, 2);
  tinted(b, -3, y, 3, 3, 1, 2);
  tinted(b, -5, y, 5, 3, 1, 2);
  b.box(-5, y, -8, 6, 1, 1, GOLD); // wingtip cannons
  b.box(-5, y, 7, 6, 1, 1, GOLD);
  tinted(b, -4, y + 2, -1, 3, 1, 2);
  tinted(b, -4, y + 3, 0, 2, 1, 1);
  b.box(-5, y, -3, 1, 2, 2, VOID);
  b.box(-5, y, 1, 1, 2, 2, VOID);
  const flame = p === 1 ? NOVA : VIOLET;
  b.box(-6, y, -3, 1, 1, 2, flame);
  b.box(-6, y, 1, 1, 1, 2, flame);
  b.box(-8, y, -2, 2, 1, 1, PINK);
  b.box(-8, y, 1, 2, 1, 1, PINK);
  if (p === 2) {
    muzzle(b, 1, y, -8, STARWHITE, PINK);
    muzzle(b, 1, y, 7 - 1, STARWHITE, PINK);
  }
};

/** Ascended Guard: radiant beings who no longer touch the ground, haloed and winged with light. */
const ascended: TroopGen = (b, p) => {
  const y = p === 1 ? 2 : 1;
  shadow(b, -1, -1, 2, 2);
  tinted(b, -1, y, -1, 2, 2, 2); // robe
  b.box(-1, y - 1, 0, 1, 1, 1, AURA);
  b.box(-1, y + 2, -1, 2, 2, 2, STARWHITE);
  b.decal('px', 1, -1, y + 2.1, 2, 0.5, GOLD);
  b.box(-1, y + 4, -1, 2, 1, 2, 0xfff2c8);
  b.decal('px', 1, -1, y + 4.3, 2, 0.4, VIOLET);
  // halo
  b.box(-2, y + 5, -2, 1, 1, 4, GOLD);
  b.box(-2, y + 6, -1, 1, 1, 2, GOLD);
  // wings of light, spread wider when striking
  const s = p === 2 ? 1 : 0;
  tinted(b, -2, y + 2, -3, 1, 3, 1);
  tinted(b, -2, y + 3 + s, -4, 1, 3, 1);
  tinted(b, -2, y + 2, 2, 1, 3, 1);
  tinted(b, -2, y + 3 + s, 3, 1, 3, 1);
  b.box(-2, y + 6 + s, -4, 1, 1, 1, AURA);
  b.box(-2, y + 6 + s, 3, 1, 1, 1, AURA);
  if (p === 2) {
    b.box(1, y + 2, 1, 5, 1, 1, STARWHITE);
    b.box(6, y + 2, 1, 1, 1, 1, AURA);
    b.box(3, y + 3, 1, 2, 1, 1, AURA);
  } else {
    b.box(1, y + 1, 1, 1, 1, 1, GOLD);
    b.box(1, y + 2, 1, 1, 5, 1, STARWHITE);
  }
};

/** The general's floating dais: a throne, a hard-light standard and orbiting shards. */
const throne: TroopGen = (b, p) => {
  const y = p === 1 ? 4 : 3;
  shadow(b, -4, -4, 8, 8);
  b.box(-1, y - 3, -1, 2, 1, 2, VIOLET);
  b.box(-2, y - 2, -2, 4, 1, 4, VOID);
  b.box(-4, y - 1, -4, 8, 1, 8, VOID_L);
  b.box(-5, y, -5, 10, 1, 10, VOID);
  b.box(-5, y + 1, -5, 10, 1, 1, GOLD);
  b.box(-5, y + 1, 4, 10, 1, 1, GOLD);
  tinted(b, -5, y + 1, -4, 1, 2, 8);
  // throne and the general
  b.box(-3, y + 1, -2, 2, 6, 4, GOLD);
  tinted(b, -1, y + 1, -1, 2, 3, 2);
  b.box(-1, y + 4, -1, 2, 1, 2, 0xfff2c8);
  tinted(b, -1, y + 5, -1, 2, 1, 2);
  b.box(0, y + 6, 0, 1, 1, 1, STARWHITE);
  if (p === 2) b.box(1, y + 3, 0, 4, 1, 1, STARWHITE);
  // hard-light standard
  b.box(-4, y + 3, 0, 1, 11, 1, GOLD);
  tinted(b, -4, y + 9, -4, 1, 4, 4);
  tinted(b, -4, y + 9, 1, 1, 4, 4);
  b.box(-4, y + 13, -3, 1, 1, 3, VIOLET);
  b.box(-4, y + 13, 1, 1, 1, 3, VIOLET);
  // orbiting shards
  const o = p === 1 ? 1 : 0;
  b.box(5, y + 3 + o, -5, 1, 2, 1, AURA);
  b.box(5, y + 4 - o, 4, 1, 2, 1, AURA);
  b.box(-7, y + 2 + o, 3, 1, 2, 1, AURA);
};

export const STELLAR = {
  infantry: legionnaire,
  spear: lancer,
  archer: singularity,
  skirmisher: nanites,
  cavalry: titan,
  horseArcher: starfighter,
  guard: ascended,
  general: throne,
};

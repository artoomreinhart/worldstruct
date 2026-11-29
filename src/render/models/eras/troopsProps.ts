// Everything on the field that is not a unit: the fallen and their wrecks, regiment standards and projectiles,
// for tech ages 1..5.
//
// Corpse variants: 0/1 fallen soldiers, 2 fallen horse / heavy vehicle, 3 light vehicle or aircraft,
// 4 gun battery or walker.
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { BATTLE_GENS } from '../battle';
import {
  ALLOY, ALLOY_D, CERAMIC, CHAR, CHAR_L, CYAN, CYAN_D, EMBER, FLASH, FLASH_O, FLASH_W, GOLD, GREY_D,
  GUNMETAL, OLIVE, OLIVE_D, PINK, SKIN, STARWHITE, STEEL, STEEL_D, TAN, TAN_D, tinted, shade, TRACK, VIOLET, VOID,
  VOID_L, WHITE, WOOD, WOOD_D,
} from './troopsParts';

const BLOOD = 0x6a2a24, SCORCH = 0x17130f;

// ---------------------------------------------------------------- the fallen
interface Dress {
  legs: number;
  body: number;
  helm: number;
  weapon: number;
  glow?: number;
  stain: number;
}
const DRESS: Dress[] = [
  { legs: 0xc8c2b0, body: 0x8a8070, helm: 0x1e1a1e, weapon: WOOD, stain: BLOOD },
  { legs: OLIVE_D, body: OLIVE, helm: 0x3c4428, weapon: GUNMETAL, stain: BLOOD },
  { legs: TAN_D, body: TAN, helm: TAN, weapon: GUNMETAL, stain: BLOOD },
  { legs: ALLOY_D, body: CERAMIC, helm: ALLOY_D, weapon: ALLOY, glow: CYAN_D, stain: SCORCH },
  { legs: VOID, body: VOID_L, helm: VOID, weapon: GOLD, glow: VIOLET, stain: SCORCH },
];

function fallenSoldier(b: VoxelBuilder, age: number, v: number): void {
  const d = DRESS[age - 1];
  if (v === 0) {
    b.decal('py', 0, -4, -2, 6, 4, d.stain);
    tinted(b, -2, 0, -1, 2, 1, 2);
    b.box(0, 0, -1, 1, 1, 2, d.body);
    b.box(1, 0, -1, 1, 1, 2, SKIN);
    b.box(2, 0, -1, 1, 1, 2, d.helm);
    b.box(-4, 0, -1, 2, 1, 1, d.legs);
    b.box(-4, 0, 0, 2, 1, 1, d.legs);
    b.box(0, 0, 2, 4, 1, 1, d.weapon);
    if (d.glow !== undefined) b.box(4, 0, 2, 1, 1, 1, d.glow);
  } else {
    b.decal('py', 0, -3, -3, 5, 5, d.stain);
    b.box(-1, 0, -2, 2, 1, 3, d.body);
    shade(b, -1, 0, 1, 2, 1, 1, 0.65);
    b.box(-1, 0, -4, 2, 1, 2, d.legs);
    tinted(b, 1, 0, -2, 1, 1, 2);
    b.box(2, 0, 0, 1, 1, 1, d.helm); // helmet rolled away
    b.box(-4, 0, 1, 3, 1, 1, d.weapon);
    if (d.glow !== undefined) b.decal('py', 1, -1, -1, 1, 1, d.glow);
  }
}

/** Scorched earth and a couple of embers under a wreck. */
function scorch(b: VoxelBuilder, x: number, z: number, w: number, d: number): void {
  b.decal('py', 0, x, z + 1, w, d - 2, SCORCH);
  b.decal('py', 0, x + 1, z, w - 2, 1, SCORCH);
  b.decal('py', 0, x + 1, z + d - 1, w - 2, 1, SCORCH);
}

/** A burnt-out tracked hull with its turret knocked askew. */
function deadTank(b: VoxelBuilder): void {
  scorch(b, -8, -6, 16, 12);
  b.box(-6, 0, -4, 11, 2, 2, TRACK);
  b.box(-6, 0, 2, 9, 2, 2, TRACK);
  b.box(4, 0, 3, 3, 1, 1, TRACK); // thrown track
  b.box(-6, 0, -2, 11, 2, 4, CHAR);
  b.box(-6, 2, -4, 11, 1, 8, CHAR_L);
  shade(b, -5, 3, -1, 5, 2, 6, 0.42); // turret, blown sideways
  b.box(-3, 5, 1, 2, 1, 2, CHAR);
  b.box(0, 3, 4, 5, 1, 1, GUNMETAL);
  b.box(2, 3, -2, 2, 1, 2, EMBER);
  b.box(2, 4, -1, 1, 2, 1, FLASH_O);
  b.box(-6, 3, -3, 1, 1, 1, EMBER);
}

/** A downed aeroplane: broken back, one wing torn off. */
function deadPlane(b: VoxelBuilder): void {
  scorch(b, -7, -6, 14, 12);
  b.box(-1, 0, -1, 6, 2, 2, CHAR_L);
  b.box(-6, 0, 0, 4, 1, 2, CHAR); // tail, snapped off
  shade(b, -7, 1, 0, 1, 3, 1, 0.6);
  shade(b, -1, 0, -7, 3, 1, 6, 0.65); // one wing flat
  shade(b, -3, 0, 4, 3, 1, 3, 0.5);
  b.box(5, 0, -3, 1, 1, 5, STEEL_D); // bent propeller
  b.box(1, 2, -1, 2, 1, 2, EMBER);
  b.box(1, 3, 0, 1, 1, 1, FLASH);
}

/** A downed helicopter lying on its side with its rotor snapped. */
function deadHeli(b: VoxelBuilder): void {
  scorch(b, -7, -6, 14, 12);
  b.box(-2, 0, -2, 6, 2, 4, CHAR_L);
  b.box(4, 0, -1, 2, 1, 2, CHAR);
  shade(b, -7, 0, 0, 5, 1, 1, 0.55);
  shade(b, -8, 0, -1, 1, 1, 3, 0.55);
  b.box(-6, 0, 3, 11, 1, 1, TRACK); // blade on the ground
  b.box(0, 2, -6, 1, 1, 5, TRACK);
  b.box(-1, 2, -1, 3, 1, 2, EMBER);
  b.box(0, 3, 0, 1, 2, 1, FLASH_O);
}

/** A wrecked gun or launcher truck. */
function deadGun(b: VoxelBuilder, wheel: number, hull: number): void {
  scorch(b, -6, -6, 12, 12);
  b.box(-4, 0, -3, 7, 1, 4, CHAR);
  b.box(-3, 1, -2, 4, 2, 3, CHAR_L);
  shade(b, -5, 0, 1, 4, 2, 2, 0.45);
  b.box(1, 2, -1, 5, 1, 1, hull); // barrel tipped off its mount
  b.box(5, 1, -1, 2, 1, 1, hull);
  b.box(-1, 0, -5, 3, 1, 1, wheel); // wheel lying flat
  b.box(0, 0, -6, 1, 1, 1, wheel);
  b.box(0, 0, -4, 1, 1, 1, wheel);
  b.box(3, 0, 2, 1, 3, 1, wheel);
  b.box(2, 1, 2, 1, 1, 1, wheel);
  b.box(4, 1, 2, 1, 1, 1, wheel);
  b.box(-2, 3, -1, 1, 1, 1, EMBER);
}

/** An armoured car on its side, wheels in the air. */
function deadCar(b: VoxelBuilder): void {
  scorch(b, -7, -6, 14, 12);
  b.box(-5, 0, -2, 9, 3, 3, CHAR_L);
  b.box(4, 0, -1, 2, 2, 2, CHAR);
  shade(b, -5, 3, -2, 9, 1, 1, 0.6);
  for (const x of [-5, 2]) b.box(x, 3, 0, 2, 1, 1, TRACK); // upturned wheels
  b.box(-1, 0, -6, 2, 1, 2, TRACK); // one torn off
  shade(b, -3, 0, 1, 4, 2, 2, 0.45); // turret rolled clear
  b.box(1, 0, 2, 4, 1, 1, GUNMETAL);
  b.box(0, 3, -1, 2, 1, 1, EMBER);
  b.box(1, 4, -1, 1, 1, 1, FLASH_O);
}

function deadHover(b: VoxelBuilder): void {
  scorch(b, -8, -6, 16, 12);
  b.box(-6, 0, -3, 11, 2, 6, CHAR_L);
  shade(b, -5, 0, -5, 8, 1, 2, 0.55);
  b.box(-3, 0, 4, 6, 1, 2, ALLOY_D); // sponson torn away
  b.box(5, 0, -2, 2, 1, 4, CERAMIC);
  shade(b, -2, 2, -1, 4, 1, 4, 0.5);
  b.box(2, 2, 1, 5, 1, 1, ALLOY_D);
  b.box(-4, 2, -2, 2, 1, 2, EMBER);
  b.box(-6, 0, 3, 1, 1, 1, CYAN_D);
  b.box(3, 2, -2, 1, 1, 1, CYAN);
}

function deadSkimmer(b: VoxelBuilder, hull: number, glow: number): void {
  scorch(b, -6, -5, 12, 10);
  b.box(-3, 0, -1, 7, 1, 2, CHAR_L);
  b.box(4, 0, 0, 2, 1, 1, hull);
  shade(b, -3, 0, -5, 3, 1, 4, 0.6);
  shade(b, -5, 0, 2, 2, 1, 3, 0.45);
  shade(b, -4, 1, -1, 2, 2, 1, 0.55);
  b.box(0, 1, -1, 1, 1, 2, EMBER);
  b.box(-4, 0, 0, 1, 1, 1, glow);
  b.box(3, 0, 3, 1, 1, 1, glow);
}

/** A felled walker: legs folded, torso face down. */
function deadWalker(b: VoxelBuilder, hull: number, trim: number, glow: number): void {
  scorch(b, -8, -7, 16, 14);
  b.box(-7, 0, -4, 5, 2, 2, CHAR_L); // legs sprawled
  b.box(-7, 0, 2, 4, 2, 2, CHAR);
  b.box(-8, 0, 4, 3, 1, 2, hull);
  b.box(-2, 0, -3, 3, 2, 6, CHAR);
  shade(b, 1, 0, -4, 5, 3, 7, 0.55); // carapace
  b.box(6, 0, -2, 2, 2, 3, hull); // head
  b.box(0, 0, -7, 7, 2, 2, trim); // arm / cannon torn free
  b.box(-1, 0, 5, 6, 1, 2, hull);
  b.box(3, 3, -1, 2, 1, 2, glow);
  b.box(-1, 2, 1, 1, 1, 1, EMBER);
  b.box(2, 3, 2, 1, 2, 1, FLASH_O);
}

const corpse: Gen = (b, a) => {
  const age = Math.max(1, Math.min(5, a.age ?? 1));
  const v = a.variant;
  if (v <= 1) {
    fallenSoldier(b, age, v);
    return;
  }
  if (age === 1) {
    if (v === 2) BATTLE_GENS.corpse!(b, { style: a.style, level: 0, variant: 2 }); // a fallen horse
    else if (v === 3) deadCar(b);
    else deadGun(b, WOOD_D, 0x9a7430);
    return;
  }
  if (age <= 3) {
    if (v === 2) deadTank(b);
    else if (v === 3) (age === 2 ? deadPlane : deadHeli)(b);
    else deadGun(b, TRACK, age === 2 ? OLIVE : TAN);
    return;
  }
  if (age === 4) {
    if (v === 2) deadHover(b);
    else if (v === 3) deadSkimmer(b, CERAMIC, CYAN);
    else deadWalker(b, CERAMIC, ALLOY_D, CYAN);
    return;
  }
  if (v === 2) deadWalker(b, VOID_L, GOLD, PINK);
  else if (v === 3) deadSkimmer(b, VOID_L, PINK);
  else deadWalker(b, VOID, VOID_L, VIOLET);
};

// ---------------------------------------------------------------- regiment standards
const banner: Gen = (b, a) => {
  switch (a.age ?? 1) {
    case 1: // regimental colours with a gold fringe and a white cross
      b.box(0, 0, 0, 1, 12, 1, WOOD_D);
      tinted(b, -1, 7, -3, 1, 5, 6);
      b.decal('px', 0, -3, 9, 6, 1, WHITE);
      b.decal('px', 0, -0.5, 7, 1, 5, WHITE);
      b.decal('nx', -1, -3, 9, 6, 1, WHITE);
      b.box(-1, 12, -3, 2, 1, 6, GOLD);
      b.box(0, 13, 0, 1, 2, 1, GOLD);
      break;
    case 2: // a swallow-tailed guidon on a thin staff
      b.box(0, 0, 0, 1, 13, 1, OLIVE_D);
      tinted(b, -1, 8, -4, 1, 5, 4);
      tinted(b, -1, 8, 1, 1, 5, 3);
      tinted(b, -1, 11, -6, 1, 2, 2);
      tinted(b, -1, 8, -6, 1, 1, 2);
      tinted(b, -1, 8, 0, 1, 5, 1);
      b.decal('px', 0, -3, 9.5, 2, 2, WHITE);
      b.box(0, 13, 0, 1, 1, 1, STEEL);
      break;
    case 3: // a flag on a radio mast with a beacon
      b.box(-1, 0, -1, 2, 1, 2, GREY_D);
      b.box(0, 1, 0, 1, 13, 1, GUNMETAL);
      tinted(b, -1, 8, -5, 1, 5, 5);
      tinted(b, -1, 8, 0, 1, 5, 2);
      b.decal('px', 0, -5, 11.5, 7, 0.7, TAN);
      b.box(0, 14, 0, 1, 1, 1, 0xff4838);
      break;
    case 4: // a projected standard: a floating panel framed in cyan light
      b.box(-1, 0, -1, 3, 1, 3, ALLOY);
      b.box(0, 1, 0, 1, 15, 1, CERAMIC);
      tinted(b, -1, 9, -5, 1, 6, 4);
      tinted(b, -1, 9, 1, 1, 6, 4);
      tinted(b, -1, 9, -1, 1, 6, 2);
      b.box(-1, 15, -5, 1, 1, 10, CYAN);
      b.box(-1, 8, -5, 1, 1, 10, CYAN_D);
      b.box(0, 16, 0, 1, 1, 1, STARWHITE);
      break;
    default: // a hard-light diamond that floats free of its emitter
      b.box(-1, 0, -1, 3, 1, 3, VOID);
      b.box(0, 1, 0, 1, 7, 1, GOLD);
      tinted(b, -1, 10, -1, 2, 1, 2);
      tinted(b, -1, 11, -2, 2, 1, 4);
      tinted(b, -1, 12, -4, 2, 3, 8);
      tinted(b, -1, 15, -2, 2, 1, 4);
      tinted(b, -1, 16, -1, 2, 1, 2);
      b.decal('px', 1, -1, 12.5, 2, 2, STARWHITE);
      b.decal('nx', -1, -1, 12.5, 2, 2, STARWHITE);
      b.box(-1, 18, -1, 2, 1, 2, VIOLET);
      b.box(0, 8, 0, 1, 1, 1, PINK);
      b.box(-1, 13, -6, 1, 1, 1, VIOLET);
      b.box(-1, 13, 5, 1, 1, 1, VIOLET);
  }
};

// ---------------------------------------------------------------- projectiles (variant = PROJECTILE_KINDS index)
const projectile: Gen = (b, a) => {
  const stellar = (a.age ?? 0) >= 5;
  switch (a.variant) {
    case 1: // bullet: a short tracer, hottest at the nose
      b.box(-3, 0, 0, 3, 1, 1, FLASH_O);
      b.box(0, 0, 0, 2, 1, 1, FLASH_W);
      break;
    case 2: // shell
      b.box(-2, 0, -1, 3, 2, 2, 0x26241f);
      b.box(1, 0, -1, 1, 2, 2, GUNMETAL);
      b.box(-3, 0, -1, 1, 2, 2, FLASH_O);
      break;
    case 3: // rocket with fins and flame
      b.box(-2, 1, 0, 5, 1, 1, 0xe8e4da);
      b.box(3, 1, 0, 1, 1, 1, 0xd83820);
      b.box(-2, 2, 0, 1, 1, 1, 0xd83820);
      b.box(-2, 0, 0, 1, 1, 1, 0xd83820);
      b.box(-2, 1, -1, 1, 1, 1, 0xd83820);
      b.box(-2, 1, 1, 1, 1, 1, 0xd83820);
      b.box(-3, 1, 0, 1, 1, 1, FLASH_W);
      b.box(-5, 1, 0, 2, 1, 1, FLASH_O);
      break;
    case 4: // laser bolt
      b.box(-4, 0, 0, 8, 1, 1, stellar ? PINK : 0xff4048);
      b.box(4, 0, 0, 1, 1, 1, STARWHITE);
      break;
    case 5: { // plasma bolt: a glowing knot with a tail
      const hot = stellar ? PINK : 0x58ffc0;
      const cool = stellar ? VIOLET : 0x18d098;
      b.box(-1, 0, -1, 2, 3, 2, hot);
      b.box(1, 1, -1, 1, 1, 2, STARWHITE);
      b.box(-2, 1, -1, 1, 1, 2, hot);
      b.box(-1, 1, -2, 2, 1, 1, cool);
      b.box(-1, 1, 1, 2, 1, 1, cool);
      b.box(-4, 1, 0, 2, 1, 1, cool);
      break;
    }
    default: // arrow
      b.box(-1, 0, 0, 2, 1, 1, 0x2a1f16);
  }
};

export const PROP_GENS = { corpse, regiment_banner: banner, projectile };
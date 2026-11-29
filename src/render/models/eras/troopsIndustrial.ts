// Tech age 1, Industrial: Line Infantry, Grenadiers, Field Artillery, Sharpshooters, Dragoons, Armoured Cars,
// Imperial Guard and a mounted officer. Bright coats in the realm colour, tall black hats, powder smoke.
import type { VoxelBuilder } from '../builder';
import { horse } from '../battle';
import {
  blast, BOOT, BRASS, crew, DARK, face, FLASH, FLASH_W, GOLD, GUNMETAL, legs, muzzle, OLIVE_D, shade, SMOKE,
  spokeWheel, STEEL, tinted, tyre, WHITE, WOOD, WOOD_D, type TroopGen,
} from './troopsParts';

const SHAKO = 0x1e1a1e, TROUSER = 0xd8d2c0, BRONZE = 0xb08840, CAR = 0x6a6e58;

/** Tinted coat with a white belt, and a tall black hat. */
function coat(b: VoxelBuilder, hatH: number, belt = true): void {
  tinted(b, -1, 1, -1, 2, 2, 2);
  if (belt) b.decal('px', 1, -1, 1.35, 2, 0.45, WHITE);
  b.box(-1, 3, -1, 2, 1, 2, 0xcaa27c); // head
  face(b, 1, 3);
  b.box(-1, 4, -1, 2, hatH - 1, 2, SHAKO);
  shade(b, -1, 3 + hatH, -1, 2, 1, 2, 0.75); // coloured crown: the side shows from above
  b.decal('px', 1, -0.5, 4, 1, 0.8, GOLD);
}

/** Musket: shouldered when ready, levelled and firing when attacking. */
function musket(b: VoxelBuilder, p: number): void {
  if (p === 2) {
    b.box(1, 2, 1, 4, 1, 1, WOOD);
    b.box(5, 2, 1, 1, 1, 1, STEEL);
    muzzle(b, 6, 2, 1);
    b.box(6, 3, 0, 2, 1, 1, SMOKE);
  } else {
    b.box(1, 1, 1, 1, 5, 1, WOOD);
    b.box(1, 6, 1, 1, 2, 1, STEEL); // bayonet
  }
}

const infantry: TroopGen = (b, p) => {
  legs(b, p, TROUSER);
  coat(b, 2);
  b.box(-2, 1, -1, 1, 1, 2, DARK); // pack
  shade(b, -2, 2, -1, 1, 1, 2, 0.6); // rolled blanket
  tinted(b, -1, 2, -2, 2, 1, 1); // shoulder wings
  musket(b, p);
};

/** Grenadiers (anti-mounted line): mitre caps, a lit bomb in the throwing hand. */
const grenadier: TroopGen = (b, p) => {
  legs(b, p, BOOT);
  tinted(b, -1, 1, -1, 2, 2, 2);
  b.decal('px', 1, -1, 1.35, 2, 0.45, WHITE);
  b.box(-1, 3, -1, 2, 1, 2, 0xcaa27c);
  face(b, 1, 3);
  // brass-badged mitre with a cloth bag in the realm colour
  tinted(b, -1, 4, -1, 1, 2, 2);
  tinted(b, 0, 4, -1, 1, 2, 2);
  b.box(0, 6, -1, 1, 1, 2, BRASS);
  b.decal('px', 1, -0.5, 4.2, 1, 1.4, BRASS);
  tinted(b, -1, 2, -2, 2, 1, 1);
  b.box(-2, 1, 0, 1, 3, 1, WOOD_D); // slung musket
  b.box(-2, 4, 0, 1, 1, 1, STEEL);
  if (p === 2) {
    // arm back, fuse burning
    tinted(b, -1, 3, 1, 1, 2, 1);
    b.box(-1, 5, 1, 2, 2, 2, 0x141416);
    b.box(0, 7, 1, 1, 1, 1, FLASH);
    b.box(0, 8, 2, 1, 1, 1, FLASH_W);
  } else {
    b.box(1, 1, 1, 1, 1, 1, 0xcaa27c);
    b.box(1, 1, -2, 1, 1, 1, 0x141416); // bomb on the belt
    b.box(1, 2, 1, 2, 2, 1, 0x141416);
    b.box(2, 4, 1, 1, 1, 1, FLASH);
  }
};

/** Field Artillery: a bronze gun on a tinted carriage with two gunners. */
const artillery: TroopGen = (b, p) => {
  const r = p === 2 ? -1 : 0; // recoil
  spokeWheel(b, r, -4);
  spokeWheel(b, r, 3);
  b.box(r, 1, -3, 1, 1, 2, WOOD_D); // axle
  b.box(r, 1, 1, 1, 1, 2, WOOD_D);
  tinted(b, r - 4, 1, -1, 5, 1, 2); // carriage trail
  tinted(b, r - 1, 2, -2, 2, 2, 1); // cheeks
  tinted(b, r - 1, 2, 1, 2, 2, 1);
  b.box(r - 5, 0, -1, 1, 1, 2, WOOD_D);
  b.box(r - 2, 2, -1, 6, 2, 2, BRONZE);
  b.box(r + 4, 2, -1, 1, 2, 2, 0x6a5020);
  if (p === 2) {
    blast(b, 4, 2, 3);
    b.box(5, 4, -2, 2, 2, 3, SMOKE);
  }
  const step = p === 1 ? 1 : 0;
  crew(b, -5 + step, -4, SHAKO, TROUSER);
  crew(b, -4 - step, 2, SHAKO, TROUSER);
  b.box(-7, 0, 0, 1, 1, 1, 0x161618); // shot pile
};

/** Sharpshooters: dark jackets, slouch hat, long rifle; they kneel to fire. */
const sharpshooter: TroopGen = (b, p) => {
  if (p === 2) {
    b.box(-2, 0, -1, 2, 1, 2, 0x5a5044);
    b.box(1, 0, 0, 1, 1, 1, 0x5a5044);
    shade(b, -1, 1, -1, 2, 1, 2, 0.82);
    b.box(-1, 2, -1, 2, 1, 2, 0xcaa27c);
    face(b, 1, 2);
    b.box(-1, 3, -2, 2, 1, 4, 0x5c4a30); // brim
    tinted(b, -2, 3, 0, 1, 2, 1); // feather
    b.box(1, 1, 1, 5, 1, 1, WOOD_D);
    muzzle(b, 6, 1, 1);
  } else {
    legs(b, p, 0x5a5044);
    shade(b, -1, 1, -1, 2, 2, 2, 0.82);
    b.box(-1, 3, -1, 2, 1, 2, 0xcaa27c);
    face(b, 1, 3);
    b.box(-1, 4, -2, 2, 1, 4, 0x5c4a30);
    tinted(b, -2, 4, 0, 1, 2, 1);
    b.box(1, 2, 1, 4, 1, 1, WOOD_D); // rifle at the trail
    b.box(5, 2, 1, 1, 1, 1, GUNMETAL);
  }
};

const dragoon: TroopGen = (b, p) => {
  horse(b, p, { coat: 0x6a3e22 });
  const y = 3;
  tinted(b, -1, y, -1, 2, 2, 2);
  b.decal('px', 1, -1, y + 0.3, 2, 0.4, WHITE);
  b.box(-1, y + 2, -1, 2, 1, 2, BRASS); // crested helmet
  face(b, 1, y + 2);
  tinted(b, -2, y + 3, 0, 3, 1, 1);
  b.box(-2, y + 1, 0, 1, 2, 1, BOOT); // horsehair tail
  if (p === 2) {
    b.box(1, y + 1, 1, 6, 1, 1, STEEL);
  } else {
    b.box(1, y, 1, 1, 1, 1, GOLD);
    b.box(1, y + 1, 1, 1, 5, 1, STEEL);
  }
};

/** Armoured Cars: a riveted box on four wheels with a drum turret and machine gun. */
const armouredCar: TroopGen = (b, p) => {
  const spin = p === 1;
  for (const x of [-6, 2]) for (const z of [-4, 3]) {
    tyre(b, x, z, 3);
    if (spin) b.decal(z < 0 ? 'nz' : 'pz', z < 0 ? z : z + 1, x, 1.7, 2, 0.5, STEEL);
  }
  b.box(-6, 2, -3, 9, 3, 6, CAR);
  b.box(3, 1, -3, 3, 2, 6, CAR); // bonnet
  b.box(6, 1, -2, 1, 2, 4, GUNMETAL); // grille
  b.box(6, 3, 2, 1, 1, 1, 0xffe8a0); // lamps
  b.box(6, 3, -3, 1, 1, 1, 0xffe8a0);
  tinted(b, -6, 4, -4, 9, 1, 1); // side rails in the realm colour
  tinted(b, -6, 4, 3, 9, 1, 1);
  tinted(b, 3, 3, -2, 2, 1, 4);
  tinted(b, -4, 5, -2, 5, 2, 4); // turret
  b.box(-3, 7, -1, 2, 1, 2, OLIVE_D);
  b.decal('px', 3, -2, 3.2, 4, 0.7, 0x18181a); // vision slit
  const len = p === 2 ? 3 : 4;
  b.box(1, 5, 0, len, 1, 1, GUNMETAL);
  if (p === 2) muzzle(b, 1 + len, 5, 0);
};

/** Imperial Guard: towering bearskins, gold epaulettes, white breeches. */
const guard: TroopGen = (b, p) => {
  legs(b, p, WHITE);
  tinted(b, -1, 1, -1, 2, 2, 2);
  b.decal('px', 1, -1, 1.35, 2, 0.45, GOLD);
  b.box(-1, 2, -2, 2, 1, 1, GOLD); // epaulettes
  b.box(-1, 2, 1, 2, 1, 1, GOLD);
  b.box(-1, 3, -1, 2, 1, 2, 0xcaa27c);
  face(b, 1, 3);
  b.box(-1, 4, -1, 2, 3, 2, 0x161214); // bearskin
  tinted(b, -1, 4, -2, 1, 3, 1); // plume
  tinted(b, -1, 7, -2, 1, 1, 1);
  b.box(-2, 1, -1, 1, 2, 2, DARK);
  if (p === 2) {
    b.box(1, 2, 2, 4, 1, 1, WOOD);
    b.box(5, 2, 2, 1, 1, 1, STEEL);
    muzzle(b, 6, 2, 2);
    b.box(6, 3, 1, 2, 1, 1, SMOKE);
  } else {
    b.box(1, 1, 2, 1, 6, 1, WOOD);
    b.box(1, 7, 2, 1, 2, 1, STEEL);
  }
};

const general: TroopGen = (b, p) => {
  horse(b, p, { coat: 0xe8e4da, lift: 1 });
  const y = 4;
  tinted(b, -1, y, -1, 2, 2, 2);
  b.box(-1, y + 1, -2, 2, 1, 1, GOLD); // epaulettes
  b.box(-1, y + 1, 1, 2, 1, 1, GOLD);
  b.box(-1, y + 2, -1, 2, 1, 2, 0xcaa27c);
  face(b, 1, y + 2);
  b.box(-1, y + 3, -3, 2, 1, 6, SHAKO); // bicorne, worn athwart
  b.box(-1, y + 4, -1, 2, 1, 2, SHAKO);
  tinted(b, -1, y + 5, 0, 1, 2, 1);
  tinted(b, -2, y, -1, 1, 2, 2); // cape
  tinted(b, -3, y, -1, 1, 1, 2);
  if (p === 2) b.box(1, y + 1, 2, 6, 1, 1, STEEL);
  else b.box(1, y, 2, 1, 5, 1, STEEL);
};

export const INDUSTRIAL = {
  infantry,
  spear: grenadier,
  archer: artillery,
  skirmisher: sharpshooter,
  cavalry: dragoon,
  horseArcher: armouredCar,
  guard,
  general,
};

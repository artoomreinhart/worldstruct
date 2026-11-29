// Tech age 2, Modern: Riflemen, Machine Gunners, Howitzers, Snipers, Tanks, Gunships (prop attack aircraft),
// Special Forces and a command car. Olive drab with realm-coloured jackets, turrets and wings.
import type { VoxelBuilder } from '../builder';
import {
  blast, crew, face, FLASH, FLASH_O, GHILLIE, GLASS, GOLD, GUNMETAL, KHAKI, legs, muzzle, OLIVE, OLIVE_D, RUBBER,
  rollingWheels, shade, shadow, SKIN, STEEL, tinted, tracks, tyre, WOOD_D, type TroopGen,
} from './troopsParts';

const HELMET = 0x3c4428, NIGHT = 0x22252c;

/** Jacket in the realm colour with webbing, a head and a broad steel helmet. */
function soldierBody(b: VoxelBuilder, y = 1, h = 2): void {
  tinted(b, -1, y, -1, 2, h, 2);
  b.decal('px', 1, -1, y + 0.1, 2, 0.5, KHAKI); // belt and pouches
  b.box(-1, y + h, -1, 2, 1, 2, HELMET);
  face(b, 1, y + h);
  shade(b, -1, y + h + 1, -1, 2, 1, 2, 0.55); // helmet cover shows the side from above
}

const rifleman: TroopGen = (b, p) => {
  if (p === 2) {
    // kneeling to fire
    b.box(-2, 0, -1, 2, 1, 2, OLIVE_D);
    b.box(1, 0, -1, 1, 1, 1, OLIVE_D);
    soldierBody(b, 1, 1);
    b.box(1, 1, 1, 3, 1, 1, GUNMETAL);
    muzzle(b, 4, 1, 1);
  } else {
    legs(b, p, OLIVE);
    soldierBody(b);
    b.box(-2, 1, -1, 1, 2, 2, KHAKI); // pack
    b.box(0, 2, 1, 1, 1, 1, WOOD_D);
    b.box(1, 2, 1, 3, 1, 1, GUNMETAL); // rifle at the ready
  }
};

/** Machine Gunners: a gunner and loader behind a tripod gun; they shoulder it to move. */
const machineGunner: TroopGen = (b, p) => {
  if (p === 1) {
    legs(b, p, OLIVE);
    soldierBody(b);
    b.box(-3, 3, 1, 7, 1, 1, GUNMETAL); // gun over the shoulder
    b.box(-3, 2, 1, 1, 1, 1, GUNMETAL);
    crew(b, -2, -4, HELMET, OLIVE);
    b.box(-1, 1, -2, 1, 1, 1, KHAKI);
    return;
  }
  // gunner, crouched
  b.box(-4, 0, -1, 2, 1, 2, OLIVE_D);
  soldierBody(b, 0, 2);
  // gun on its tripod
  b.box(3, 0, -1, 1, 1, 1, GUNMETAL);
  b.box(3, 0, 1, 1, 1, 1, GUNMETAL);
  b.box(3, 1, 0, 1, 1, 1, GUNMETAL);
  b.box(2, 2, 0, 4, 1, 1, GUNMETAL);
  b.box(2, 1, -1, 1, 1, 1, KHAKI); // belt
  if (p === 2) {
    muzzle(b, 6, 2, 0);
    b.box(2, 2, -1, 1, 1, 1, FLASH); // brass flying
  }
  // loader and ammunition box
  tinted(b, -1, 0, -3, 2, 1, 1);
  b.box(-1, 1, -3, 2, 1, 1, HELMET);
  b.box(1, 0, -3, 2, 1, 1, KHAKI);
};

/** Howitzers: a heavy gun with split trails, shield plates and an elevated tube. */
const howitzer: TroopGen = (b, p) => {
  const r = p === 2 ? -1 : 0;
  tyre(b, -1 + r, -4, 3);
  tyre(b, -1 + r, 3, 3);
  tinted(b, 1 + r, 2, -4, 1, 3, 3); // shield halves
  tinted(b, 1 + r, 2, 1, 1, 3, 3);
  b.box(-2 + r, 1, -3, 3, 1, 6, OLIVE_D);
  b.box(-6, 0, -3, 4, 1, 1, OLIVE_D); // split trails
  b.box(-6, 0, 2, 4, 1, 1, OLIVE_D);
  b.box(-2 + r, 2, -1, 3, 2, 2, OLIVE); // breech
  // tube climbing forward
  b.box(1 + r, 3, -1, 2, 2, 2, OLIVE);
  b.box(3 + r, 4, -1, 2, 2, 2, OLIVE);
  b.box(5 + r, 5, -1, 2, 2, 2, GUNMETAL);
  if (p === 2) {
    blast(b, 6, 6, 2);
    b.box(6, 4, -2, 1, 1, 1, FLASH_O);
    b.box(6, 4, 1, 1, 1, 1, FLASH_O);
  }
  const step = p === 1 ? 1 : 0;
  crew(b, -5 + step, -1, HELMET, OLIVE);
  crew(b, -3 - step, -6, HELMET, OLIVE);
  b.box(-4, 0, 3, 2, 1, 2, KHAKI); // shell crate
};

/** Snipers: ghillie capes and a scoped rifle, lying flat unless on the move. */
const sniper: TroopGen = (b, p) => {
  if (p === 1) {
    legs(b, p, GHILLIE);
    b.box(-1, 1, -1, 2, 2, 2, GHILLIE);
    tinted(b, -2, 2, -1, 1, 1, 2);
    b.box(-2, 1, -1, 1, 1, 2, GHILLIE);
    b.box(-1, 3, -1, 2, 1, 2, 0x3e4a22);
    face(b, 1, 3, -0.5, 0x8a7a50);
    tinted(b, -1, 4, -1, 2, 1, 2); // beret
    b.box(0, 2, 1, 5, 1, 1, GUNMETAL);
    return;
  }
  b.box(-6, 0, -1, 3, 1, 2, 0x3e4a22); // legs
  b.box(-3, 0, -1, 3, 1, 2, GHILLIE);
  tinted(b, -3, 1, -1, 2, 1, 2); // back flash
  b.box(-1, 1, -1, 1, 1, 2, GHILLIE);
  b.box(0, 0, -1, 2, 2, 2, 0x3e4a22);
  tinted(b, 0, 2, -1, 2, 1, 2);
  face(b, 2, 1, -0.5, 0x8a7a50);
  b.box(0, 1, 1, 6, 1, 1, GUNMETAL);
  b.box(2, 2, 1, 2, 1, 1, 0x14161a); // scope
  b.box(5, 0, 1, 1, 1, 1, GUNMETAL); // bipod
  if (p === 2) muzzle(b, 6, 1, 1);
};

/** Tanks: slab hull on wide tracks, boxy turret in the realm colour. */
const tank: TroopGen = (b, p) => {
  tracks(b, -7, 13, 2, p);
  b.box(-6, 1, -2, 12, 1, 4, OLIVE_D); // belly
  b.box(-7, 2, -4, 13, 1, 8, OLIVE); // deck
  b.box(6, 1, -3, 1, 1, 6, OLIVE);
  shade(b, -7, 3, -3, 2, 1, 6, 0.6); // engine deck
  tinted(b, -4, 3, -3, 7, 2, 6); // turret
  b.box(-3, 5, -2, 4, 1, 4, OLIVE);
  b.box(-2, 6, 0, 2, 1, 2, OLIVE_D); // cupola
  b.decal('py', 6, -3, -2, 1, 4, 0xece8dc);
  b.box(3, 3, -1, 1, 2, 2, OLIVE_D); // mantlet
  const len = p === 2 ? 2 : 3;
  b.box(4, 4, 0, len, 1, 1, GUNMETAL);
  if (p === 2) blast(b, 4 + len, 3, 2);
  else b.box(7, 4, 0, 1, 1, 1, OLIVE_D); // muzzle brake
};

/** Gunships: a straight-winged ground-attack aeroplane, flying low over the field. */
const gunship: TroopGen = (b, p) => {
  const y = 7;
  shadow(b, -4, -1, 8, 2);
  shadow(b, -1, -5, 2, 4);
  shadow(b, -1, 1, 2, 4);
  b.box(-5, y, -1, 10, 2, 2, OLIVE);
  b.box(-7, y, -1, 2, 1, 2, OLIVE);
  b.box(5, y, -1, 2, 2, 2, GUNMETAL); // engine cowling
  tinted(b, -1, y, -8, 3, 1, 7); // wings
  tinted(b, -1, y, 1, 3, 1, 7);
  b.decal('py', y + 1, -0.5, -6, 1.5, 1.5, 0xece8dc); // roundels
  b.decal('py', y + 1, -0.5, 4.5, 1.5, 1.5, 0xece8dc);
  tinted(b, -7, y + 1, -3, 2, 1, 6); // tailplane
  tinted(b, -7, y + 2, 0, 2, 2, 1); // fin
  b.box(-1, y + 2, -1, 3, 1, 2, GLASS); // canopy
  b.box(0, y - 1, -4, 2, 1, 2, OLIVE_D); // gun pods
  b.box(0, y - 1, 2, 2, 1, 2, OLIVE_D);
  // propeller: alternate blades so it flickers
  if (p === 1) b.box(7, y - 2, 0, 1, 6, 1, STEEL);
  else {
    b.box(7, y, -3, 1, 1, 6, STEEL);
    b.box(7, y + 1, 0, 1, 1, 1, GOLD);
  }
  if (p === 2) {
    muzzle(b, 2, y - 1, -4);
    muzzle(b, 2, y - 1, 2);
  }
};

/** Special Forces: night-black kit, realm-coloured berets and packs. */
const specialForces: TroopGen = (b, p) => {
  legs(b, p, NIGHT);
  b.box(-1, 1, -1, 2, 2, 2, NIGHT);
  tinted(b, -1, 2, -2, 2, 1, 1); // shoulder flashes
  tinted(b, -1, 2, 1, 2, 1, 1);
  tinted(b, -2, 1, -1, 1, 2, 2); // pack
  b.box(-1, 3, -1, 2, 1, 2, 0x5a5a40);
  face(b, 1, 3, -0.5, 0x6a6a48);
  tinted(b, -1, 4, -1, 2, 1, 2); // beret
  tinted(b, -1, 4, 1, 1, 1, 1);
  b.decal('px', 1, -1, 3.5, 2, 0.35, 0x60ff90); // goggles
  if (p === 2) {
    b.box(1, 2, 0, 3, 1, 1, GUNMETAL);
    muzzle(b, 4, 2, 0);
  } else {
    b.box(1, 1, 0, 1, 1, 1, GUNMETAL);
    b.box(1, 2, 0, 3, 1, 1, GUNMETAL);
  }
};

/** Command car: an open staff car with the general standing in the back and a tall whip aerial with a pennant. */
const commandCar: TroopGen = (b, p) => {
  rollingWheels(b, [-5, 3], p);
  b.box(-6, 1, -3, 12, 2, 6, OLIVE);
  tinted(b, -5, 2, -4, 8, 1, 1); // side stripes
  tinted(b, -5, 2, 3, 8, 1, 1);
  tinted(b, 3, 3, -2, 3, 1, 4); // bonnet
  b.box(2, 3, -3, 1, 2, 6, OLIVE_D); // windscreen frame
  b.decal('px', 3, -2.5, 3.8, 5, 1, GLASS);
  b.box(6, 1, -2, 1, 1, 4, GUNMETAL);
  crew(b, 0, 0, HELMET, OLIVE, 3);
  // the general, standing
  tinted(b, -3, 3, -2, 2, 3, 2);
  b.box(-3, 6, -2, 2, 1, 2, SKIN);
  b.box(-3, 7, -2, 2, 1, 2, HELMET);
  b.decal('py', 8, -2.5, -1.5, 1, 1, GOLD);
  if (p === 2) b.box(-1, 5, -2, 4, 1, 1, OLIVE); // pointing the way
  b.box(-6, 3, 2, 1, 9, 1, GUNMETAL); // aerial
  tinted(b, -5, 9, 2, 4, 3, 1);
  tinted(b, -1, 10, 2, 1, 1, 1);
  b.box(-6, 12, 2, 1, 1, 1, GOLD);
  b.box(-7, 2, -2, 1, 2, 4, RUBBER); // spare wheel
};

export const MODERN = {
  infantry: rifleman,
  spear: machineGunner,
  archer: howitzer,
  skirmisher: sniper,
  cavalry: tank,
  horseArcher: gunship,
  guard: specialForces,
  general: commandCar,
};

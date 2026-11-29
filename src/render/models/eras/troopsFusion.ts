// Tech age 4, Fusion (near future): Exo Troopers, Rail Gunners, Plasma Artillery, Combat Drones, Hover Tanks,
// Grav Skimmers, Mech Walkers and a hovering command platform. White ceramic armour, realm-coloured plates,
// cyan light; hovering machines cast a shadow and ride on a glow.
import type { VoxelBuilder } from '../builder';
import {
  ALLOY, ALLOY_D, CERAMIC, CYAN, CYAN_D, muzzle, shadow, tinted, type TroopGen,
} from './troopsParts';

const SPARK = 0xe8ffff, PLASMA = 0x60ffc8, PLASMA_D = 0x18d098;

/** Thick armoured legs (2 tall), planted wide; pose 1 strides. */
function exoLegs(b: VoxelBuilder, p: number): void {
  const f = p === 1 ? 1 : 0;
  b.box(-1 + f, 0, -2, 2, 1, 1, ALLOY_D);
  b.box(-1 - f, 0, 1, 2, 1, 1, ALLOY_D);
  b.box(-1, 1, -1, 2, 1, 2, ALLOY);
}

/** Powered armour: a ceramic chest with a realm-coloured plate, huge pauldrons and a visored helm. */
function exoTorso(b: VoxelBuilder, y = 2): void {
  b.box(-1, y, -1, 2, 2, 2, CERAMIC);
  tinted(b, -1, y + 1, -2, 2, 2, 1); // pauldrons
  tinted(b, -1, y + 1, 1, 2, 2, 1);
  b.decal('px', 1, -1, y + 0.2, 2, 0.9, ALLOY);
  b.box(-2, y, -1, 1, 3, 2, ALLOY); // reactor pack
  b.box(-2, y + 3, -1, 1, 1, 2, CYAN_D);
  b.box(-1, y + 2, -1, 2, 1, 2, ALLOY_D); // helm
  b.decal('px', 1, -1, y + 2.25, 2, 0.5, CYAN);
  tinted(b, -1, y + 3, -1, 2, 1, 2);
}

const exoTrooper: TroopGen = (b, p) => {
  exoLegs(b, p);
  exoTorso(b);
  const y = p === 2 ? 3 : 2;
  b.box(0, y, 2, 4, 1, 1, ALLOY_D);
  b.box(4, y, 2, 1, 1, 1, CYAN);
  if (p === 2) muzzle(b, 5, y, 2, SPARK, CYAN);
};

/** Rail Gunners: a braced suit with a gun longer than the man, glowing coils along it. */
const railGunner: TroopGen = (b, p) => {
  exoLegs(b, p === 1 ? 1 : 0);
  exoTorso(b);
  const y = p === 2 ? 3 : 2;
  const r = p === 2 ? -1 : 0;
  b.box(-4 + r, y, 2, 3, 2, 1, ALLOY); // capacitor
  b.box(-1 + r, y, 2, 7, 1, 1, ALLOY_D);
  b.box(-1 + r, y + 1, 2, 7, 1, 1, CERAMIC);
  b.decal('py', y + 2, 0 + r, 2, 1, 1, CYAN);
  b.decal('py', y + 2, 2 + r, 2, 1, 1, CYAN);
  b.decal('py', y + 2, 4 + r, 2, 1, 1, CYAN);
  b.box(6 + r, y, 2, 1, 2, 1, CYAN_D);
  if (p === 2) {
    b.box(6, y, 2, 2, 2, 1, SPARK);
    b.box(6, y + 2, 2, 1, 1, 1, CYAN);
    b.box(6, y - 1, 2, 1, 1, 1, CYAN);
    b.box(7, y, 1, 1, 2, 1, CYAN);
    b.box(7, y, 3, 1, 2, 1, CYAN);
  }
};

/** Plasma Artillery: a hovering mount carrying a fat, ringed accelerator that lobs green fire. */
const plasmaArtillery: TroopGen = (b, p) => {
  shadow(b, -5, -3, 9, 6);
  b.box(-4, 1, -2, 7, 1, 4, CYAN); // lift field
  b.box(-6, 2, -4, 11, 1, 8, ALLOY);
  tinted(b, -6, 3, -4, 5, 2, 2); // flank housings
  tinted(b, -6, 3, 2, 5, 2, 2);
  b.box(-5, 3, -2, 4, 3, 4, CERAMIC); // reactor
  b.decal('py', 6, -4, -1, 2, 2, PLASMA);
  // barrel climbing forward with glowing rings (they flare when it fires)
  const ring = p === 2 ? PLASMA : PLASMA_D;
  b.box(-1, 4, -1, 2, 2, 2, ALLOY_D);
  b.box(1, 4, -2, 1, 4, 4, ring);
  b.box(2, 5, -1, 2, 2, 2, ALLOY_D);
  b.box(4, 5, -2, 1, 4, 4, ring);
  b.box(5, 6, -1, 2, 2, 2, CERAMIC);
  tinted(b, -6, 5, -4, 2, 1, 2);
  tinted(b, -6, 5, 2, 2, 1, 2);
  if (p === 2) {
    b.box(7, 6, -2, 1, 2, 4, PLASMA);
    b.box(6, 8, -1, 2, 1, 2, SPARK);
    b.box(6, 5, -1, 2, 1, 2, SPARK);
  } else if (p === 1) b.decal('px', 7, -1, 6, 2, 2, PLASMA);
};

/** Combat Drones: unmanned saucers on thrusters. */
const combatDrone: TroopGen = (b, p) => {
  const y = p === 1 ? 5 : 4;
  shadow(b, -2, -2, 4, 4);
  tinted(b, -2, y, -1, 4, 1, 2);
  b.box(2, y, -1, 1, 1, 2, CERAMIC);
  b.box(-1, y + 1, -1, 2, 1, 2, ALLOY);
  b.decal('py', y + 2, -0.5, -0.5, 1, 1, CYAN);
  tinted(b, -1, y, -2, 2, 1, 1);
  tinted(b, -1, y, 1, 2, 1, 1);
  b.box(-1, y, -3, 2, 1, 1, ALLOY_D); // engine pods
  b.box(-1, y, 2, 2, 1, 1, ALLOY_D);
  b.box(-1, y - 1, -3, 1, 1, 1, p === 1 ? SPARK : CYAN);
  b.box(-1, y - 1, 2, 1, 1, 1, p === 1 ? SPARK : CYAN);
  b.decal('px', 3, -0.5, y + 0.15, 1, 0.7, 0xff3828); // eye
  if (p === 2) muzzle(b, 3, y, 0, SPARK, CYAN);
};

/** Hover Tanks: a faceted wedge floating on its lift field. */
const hoverTank: TroopGen = (b, p) => {
  const y = p === 1 ? 3 : 2;
  shadow(b, -6, -4, 12, 8);
  b.box(-5, y - 1, -3, 9, 1, 6, p === 1 ? CYAN : CYAN_D); // lift field
  b.box(-7, y, -3, 13, 2, 6, CERAMIC);
  b.box(6, y, -2, 1, 1, 4, CERAMIC);
  b.box(7, y, -1, 1, 1, 2, ALLOY);
  tinted(b, -6, y, -5, 9, 2, 2); // side sponsons
  tinted(b, -6, y, 3, 9, 2, 2);
  b.box(3, y, -5, 2, 1, 2, ALLOY);
  b.box(3, y, 3, 2, 1, 2, ALLOY);
  b.box(-8, y, -4, 1, 1, 2, CYAN); // drive jets
  b.box(-8, y, 2, 1, 1, 2, CYAN);
  b.box(-4, y + 2, -2, 6, 1, 4, ALLOY); // turret
  tinted(b, -4, y + 3, -2, 5, 1, 4);
  b.box(-2, y + 4, -1, 2, 1, 2, ALLOY_D);
  b.decal('px', 2, -1, y + 2.2, 2, 0.6, CYAN);
  const len = p === 2 ? 4 : 5;
  b.box(2, y + 3, -1, len, 1, 1, ALLOY_D);
  b.box(2, y + 3, 0, len, 1, 1, ALLOY_D);
  b.box(2 + len, y + 3, -1, 1, 1, 2, CYAN);
  if (p === 2) {
    b.box(7, y + 2, -1, 1, 3, 2, PLASMA);
    b.box(7, y + 3, -2, 1, 1, 1, SPARK);
    b.box(7, y + 3, 1, 1, 1, 1, SPARK);
  }
};

/** Grav Skimmers: darts with swept realm-coloured wings and a rider under glass. */
const gravSkimmer: TroopGen = (b, p) => {
  const y = p === 1 ? 6 : 5;
  shadow(b, -4, -1, 9, 2);
  shadow(b, -4, -3, 3, 6);
  b.box(-5, y, -1, 10, 1, 2, CERAMIC);
  b.box(5, y, -1, 2, 1, 1, CERAMIC);
  b.box(7, y, -1, 1, 1, 1, CYAN);
  // swept wings
  tinted(b, -2, y, -3, 4, 1, 2);
  tinted(b, -4, y, -5, 3, 1, 2);
  tinted(b, -5, y, -6, 2, 1, 1);
  tinted(b, -2, y, 1, 4, 1, 2);
  tinted(b, -4, y, 3, 3, 1, 2);
  tinted(b, -5, y, 5, 2, 1, 1);
  b.box(-2, y + 1, -1, 4, 1, 2, ALLOY);
  b.box(1, y + 2, -1, 2, 1, 2, CYAN); // canopy
  tinted(b, -4, y + 1, -1, 2, 2, 1); // twin fins
  tinted(b, -4, y + 1, 0, 1, 1, 1);
  b.box(-6, y, -1, 1, 1, 2, p === 1 ? SPARK : CYAN); // drive
  b.box(-7, y, -1, 1, 1, 1, CYAN_D);
  b.box(-3, y - 1, -4, 2, 1, 1, CYAN_D);
  b.box(-3, y - 1, 3, 2, 1, 1, CYAN_D);
  if (p === 2) {
    muzzle(b, -1, y, -5, SPARK, CYAN);
    muzzle(b, -1, y, 3, SPARK, CYAN);
  }
};

/** Mech Walkers: two-legged war machines with a gun pod for each arm. */
const mechWalker: TroopGen = (b, p) => {
  const f = p === 1 ? 2 : 0;
  const lean = p === 1 ? 1 : 0;
  // legs: foot, shin, knee, thigh
  for (const [z, dx] of [[-3, f], [2, -f]] as const) {
    b.box(-1 + dx, 0, z, 4, 1, 1, ALLOY_D);
    b.box(-1 + dx, 1, z, 2, 2, 1, ALLOY);
    b.box(-2 + lean * (dx > 0 ? 1 : 0), 3, z, 2, 2, 1, CERAMIC);
    b.box(-1, 5, z, 2, 1, 1, ALLOY_D);
  }
  b.box(-2, 5, -2, 3, 1, 4, ALLOY_D); // hips
  const y = 6;
  tinted(b, -3, y, -2, 5, 3, 4); // torso
  b.box(2, y, -2, 1, 2, 4, CERAMIC);
  b.decal('px', 3, -1.5, y + 0.7, 3, 0.9, CYAN); // cockpit
  b.box(-4, y, -2, 1, 3, 4, ALLOY); // reactor
  b.box(-4, y + 3, -1, 1, 1, 2, CYAN_D);
  tinted(b, -2, y + 3, -1, 3, 1, 2);
  b.box(-2, y + 4, -2, 1, 2, 1, ALLOY_D); // aerial
  // arm cannons
  for (const z of [-4, 2]) {
    b.box(-2, y, z, 4, 2, 2, CERAMIC);
    tinted(b, -2, y + 2, z, 3, 1, 2);
    b.box(2, y, z, p === 2 ? 3 : 4, 1, 1, ALLOY_D);
    if (p === 2) muzzle(b, 5, y, z, SPARK, CYAN);
  }
};

/** Command platform: a floating disc with the general at a holo-table under a projected standard. */
const commandPlatform: TroopGen = (b, p) => {
  const y = p === 1 ? 3 : 2;
  shadow(b, -5, -5, 10, 10);
  b.box(-3, y - 1, -3, 6, 1, 6, p === 1 ? CYAN : CYAN_D);
  b.box(-5, y, -4, 10, 1, 8, ALLOY);
  b.box(-4, y, -5, 8, 1, 1, ALLOY);
  b.box(-4, y, 4, 8, 1, 1, ALLOY);
  tinted(b, -5, y + 1, -4, 2, 1, 8);
  tinted(b, -3, y + 1, -5, 6, 1, 1);
  tinted(b, -3, y + 1, 4, 6, 1, 1);
  // the general
  b.box(0, y + 1, -1, 2, 1, 2, ALLOY_D);
  tinted(b, 0, y + 2, -1, 2, 2, 2);
  tinted(b, -1, y + 1, -1, 1, 3, 2); // cloak
  b.box(0, y + 4, -1, 2, 1, 2, 0xe0b48c);
  b.box(0, y + 5, -1, 2, 1, 2, CERAMIC);
  if (p === 2) b.box(2, y + 3, 0, 3, 1, 1, CERAMIC);
  b.box(3, y + 1, -2, 2, 2, 4, ALLOY_D); // holo table
  b.decal('py', y + 3, 3, -2, 2, 4, CYAN);
  // holographic standard
  b.box(-5, y + 2, 0, 1, 9, 1, CERAMIC);
  tinted(b, -4, y + 6, 0, 4, 4, 1);
  b.box(-4, y + 10, 0, 4, 1, 1, CYAN);
  b.box(-4, y + 5, 0, 4, 1, 1, CYAN);
  b.box(-5, y + 11, 0, 1, 1, 1, SPARK);
};

export const FUSION = {
  infantry: exoTrooper,
  spear: railGunner,
  archer: plasmaArtillery,
  skirmisher: combatDrone,
  cavalry: hoverTank,
  horseArcher: gravSkimmer,
  guard: mechWalker,
  general: commandPlatform,
};

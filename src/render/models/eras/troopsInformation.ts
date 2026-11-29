// Tech age 3, Information: Mechanized Infantry (wheeled carriers with dismounts), Anti-Armour Teams, Rocket
// Batteries, Drone Operators, Battle Tanks, Attack Helicopters, Cyber Commandos and a command vehicle.
// Desert tan and grey composite with realm-coloured armour panels and the odd glowing screen.
import type { VoxelBuilder } from '../builder';
import {
  blast, face, FLASH, FLASH_O, FLASH_W, GLASS, GREY, GREY_D, GUNMETAL, legs, muzzle, shade, shadow,
  rollingWheels, SMOKE, SMOKE_D, STEEL, TAN, TAN_D, tinted, tracks, tyre, CYAN, type TroopGen,
} from './troopsParts';

const ARMOUR = 0x23272f, LED = 0x50ffb0, HELI = 0x59606a;

/** A modern trooper at (x, z): tan fatigues, realm-coloured plate carrier, helmet with a visor strip. */
function trooper(b: VoxelBuilder, x: number, z: number, y = 1, h = 2): void {
  tinted(b, x, y, z, 2, h, 2);
  b.decal('px', x + 2, z, y + 0.15, 2, 0.55, TAN_D);
  b.box(x, y + h, z, 2, 1, 2, TAN);
  face(b, x + 2, y + h, z + 0.5);
  b.decal('px', x + 2, z, y + h + 0.6, 2, 0.4, ARMOUR);
}

/** Mechanized Infantry: an eight-wheeled carrier with a rifleman on foot beside it. */
const mechInfantry: TroopGen = (b, p) => {
  for (const x of [-5, -2, 1]) {
    tyre(b, x, -5, 2);
    tyre(b, x, 0, 2);
    if (p === 1) {
      b.decal('pz', 1, x, 1.35, 2, 0.4, STEEL);
      b.decal('nz', -5, x, 1.35, 2, 0.4, STEEL);
    }
  }
  b.box(-5, 1, -4, 9, 2, 4, TAN);
  b.box(4, 1, -4, 1, 1, 4, TAN_D);
  b.decal('pz', 0, -4, 1.3, 7, 1.4, 0xffffff, 1); // hull flash
  b.decal('nz', -4, -4, 1.3, 7, 1.4, 0xffffff, 1);
  tinted(b, -5, 3, -4, 7, 1, 4); // roof panel
  b.box(2, 3, -4, 2, 1, 4, TAN);
  b.decal('px', 4, -3, 2.1, 2, 0.7, GLASS);
  b.box(-3, 4, -3, 3, 1, 2, TAN_D); // turret
  b.box(0, 4, -2, p === 2 ? 3 : 4, 1, 1, GUNMETAL);
  if (p === 2) muzzle(b, 3, 4, -2);
  b.box(-4, 4, -1, 1, 2, 1, GUNMETAL);
  // the dismounted rifleman
  if (p === 1) {
    b.box(1, 0, 2, 2, 1, 1, TAN_D);
    b.box(-1, 0, 3, 2, 1, 1, TAN_D);
  } else b.box(0, 0, 2, 2, 1, 2, TAN_D);
  trooper(b, 0, 2);
  b.box(2, 2, 3, 2, 1, 1, GUNMETAL);
  if (p === 2) muzzle(b, 4, 2, 3);
};

/** Anti-Armour Teams: a missile launcher on one shoulder, a spotter with a designator beside. */
const antiArmour: TroopGen = (b, p) => {
  if (p === 1) legs(b, p, TAN_D);
  else {
    b.box(-2, 0, -1, 2, 1, 2, TAN_D);
    b.box(1, 0, -1, 1, 1, 1, TAN_D);
  }
  trooper(b, -1, -1);
  b.box(-3, 3, 1, 8, 1, 1, 0x4c5638); // launch tube
  tinted(b, -1, 4, 1, 2, 1, 1); // sight unit
  b.box(5, 3, 1, 1, 1, 1, GUNMETAL);
  if (p === 2) {
    muzzle(b, 6, 3, 1, FLASH_W, FLASH_O);
    // backblast
    b.box(-5, 3, 1, 2, 1, 1, FLASH);
    b.box(-6, 2, 0, 1, 2, 3, SMOKE);
    b.box(-7, 3, 1, 1, 2, 1, SMOKE_D);
  } else b.box(-4, 3, 1, 1, 1, 1, GUNMETAL);
  // spotter
  b.box(-1, 0, -4, 2, 1, 2, TAN_D);
  tinted(b, -1, 1, -4, 2, 1, 2);
  b.box(-1, 2, -4, 2, 1, 2, TAN);
  b.box(1, 2, -4, 1, 1, 1, ARMOUR);
  b.decal('px', 2, -4, 2.2, 1, 0.6, LED);
};

/** Rocket Batteries: a six-wheeled launcher truck with a tilted pod of tubes. */
const rocketBattery: TroopGen = (b, p) => {
  for (const x of [-6, -3, 3]) {
    tyre(b, x, -4, 2);
    tyre(b, x, 3, 2);
    if (p === 1) {
      b.decal('pz', 4, x, 1.35, 2, 0.4, STEEL);
      b.decal('nz', -4, x, 1.35, 2, 0.4, STEEL);
    }
  }
  if (p === 1) b.box(4, 6, 0, 1, 1, 1, 0xffa820); // convoy beacon
  b.box(-7, 1, -3, 14, 1, 6, GREY_D); // chassis
  b.box(3, 2, -3, 3, 3, 6, TAN); // cab
  tinted(b, 3, 5, -3, 3, 1, 6);
  b.decal('px', 6, -2.5, 3.2, 5, 1.2, GLASS);
  b.box(6, 2, -2, 1, 1, 4, TAN_D);
  b.box(-4, 2, -2, 3, 1, 4, TAN_D); // turntable
  // the pod, stepped up towards the front
  tinted(b, -7, 3, -3, 4, 3, 6);
  tinted(b, -3, 4, -3, 3, 3, 6);
  tinted(b, 0, 5, -3, 2, 3, 6);
  for (const z of [-2.5, -0.5, 1.5]) for (const y of [5.3, 6.6]) b.decal('px', 2, z, y, 1, 0.9, 0x101014);
  b.decal('py', 8, 0, -1, 2, 2, TAN_D);
  if (p === 2) {
    b.box(2, 6, -2, 2, 1, 1, 0xe8e4da); // missile leaving the tube
    b.box(4, 6, -2, 1, 1, 1, 0xd83820);
    muzzle(b, 2, 7, 1);
    // exhaust
    b.box(-8, 3, -2, 1, 2, 4, FLASH);
    b.box(-8, 5, -1, 1, 1, 2, FLASH_W);
    b.box(-8, 0, -3, 1, 2, 6, SMOKE);
  }
};

/** A little quadcopter whose rotors flicker between two shapes. */
function quadcopter(b: VoxelBuilder, x: number, y: number, p: number): void {
  tinted(b, x, y, -1, 2, 1, 2);
  b.box(x, y - 1, -1, 1, 1, 2, ARMOUR);
  for (const [dx, dz] of [[-1, -2], [2, -2], [-1, 1], [2, 1]]) {
    b.box(x + dx, y, dz, 1, 1, 1, GREY_D);
    if (p === 1) b.box(x + dx, y + 1, dz + (dz < 0 ? -1 : 0), 1, 1, 2, STEEL);
    else b.box(x + dx - (dx < 0 ? 1 : 0), y + 1, dz, 2, 1, 1, STEEL);
  }
  b.decal('px', x + 2, -0.5, y + 0.2, 1, 0.6, 0xff4030);
}

/** Drone Operators: a kneeling pilot with a lit tablet and his drone overhead. */
const droneOperator: TroopGen = (b, p) => {
  if (p === 1) legs(b, p, TAN_D);
  else b.box(-4, 0, -1, 3, 1, 2, TAN_D);
  trooper(b, -3, -1);
  b.box(-1, 2, -1, 1, 1, 2, ARMOUR); // control tablet
  b.decal('py', 3, -1, -1, 1, 2, CYAN);
  shade(b, -4, 1, -1, 1, 2, 2, 0.65); // radio pack
  tinted(b, -3, 2, -2, 2, 1, 1); // shoulder flash
  b.box(-4, 3, 0, 1, 3, 1, GUNMETAL);
  const y = p === 1 ? 7 : 8;
  shadow(b, 2, -1, 3, 2);
  quadcopter(b, 3, y, p);
  if (p === 2) muzzle(b, 5, y - 1, 0);
};

/** Battle Tanks: long, low and angular, with realm-coloured skirts and a big smoothbore. */
const battleTank: TroopGen = (b, p) => {
  tracks(b, -7, 13, 2, p);
  tinted(b, -7, 2, -5, 12, 1, 1); // side skirts
  tinted(b, -7, 2, 4, 12, 1, 1);
  b.box(-6, 1, -2, 12, 1, 4, TAN_D);
  b.box(-7, 2, -4, 13, 1, 8, TAN);
  b.box(6, 1, -4, 1, 1, 8, TAN_D); // sloped nose
  b.box(7, 1, -3, 1, 1, 6, TAN_D);
  shade(b, -7, 3, -3, 2, 1, 6, 0.55);
  // wedge turret
  b.box(-4, 3, -4, 6, 2, 8, TAN);
  b.box(2, 3, -3, 1, 2, 6, TAN_D);
  b.box(3, 3, -2, 1, 1, 4, TAN_D);
  tinted(b, -3, 5, -3, 4, 1, 6);
  b.box(-2, 6, 1, 2, 1, 2, GREY_D); // sights
  b.decal('px', 0, 1.2, 6.2, 1.5, 0.6, CYAN);
  b.box(-4, 5, -4, 1, 5, 1, GUNMETAL); // whip aerial
  const len = p === 2 ? 4 : 5;
  b.box(3, 4, 0, len, 1, 1, GREY_D);
  if (p === 2) blast(b, 7, 3, 1);
  else b.box(5, 5, 0, 1, 1, 1, GREY_D); // bore evacuator
};

/** Attack Helicopters: tandem cockpit, stub wings with rocket pods and a flickering main rotor. */
const attackHeli: TroopGen = (b, p) => {
  const y = 6;
  shadow(b, -5, -1, 10, 2);
  shadow(b, -1, -3, 2, 6);
  b.box(-2, y, -1, 6, 3, 2, HELI);
  b.box(4, y, -1, 2, 2, 2, HELI);
  b.box(6, y, -1, 1, 1, 2, GUNMETAL); // sensor turret
  b.box(3, y + 3, -1, 1, 1, 2, GLASS);
  b.box(4, y + 2, -1, 2, 1, 2, GLASS);
  b.box(0, y + 3, -1, 3, 1, 2, GLASS);
  tinted(b, -7, y + 1, 0, 5, 1, 1); // tail boom
  tinted(b, -8, y + 1, 0, 1, 4, 1); // fin
  tinted(b, -7, y + 1, -2, 1, 1, 2);
  b.box(-8, y + 2, 1, 1, 1, 1, STEEL); // tail rotor
  if (p === 1) b.box(-8, y + 1, 1, 1, 1, 1, STEEL);
  else b.box(-8, y + 3, 1, 1, 1, 1, STEEL);
  tinted(b, 0, y + 1, -4, 2, 1, 3); // stub wings
  tinted(b, 0, y + 1, 1, 2, 1, 3);
  b.box(0, y, -4, 3, 1, 1, GUNMETAL); // rocket pods
  b.box(0, y, 3, 3, 1, 1, GUNMETAL);
  tinted(b, -2, y + 3, -1, 2, 1, 2); // engine cowl
  b.box(0, y + 4, 0, 1, 1, 1, GUNMETAL); // mast
  if (p === 1) {
    b.box(0, y + 5, -7, 1, 1, 15, 0x1c1e22);
  } else {
    b.box(-7, y + 5, 0, 15, 1, 1, 0x1c1e22);
  }
  b.box(-1, y - 2, -3, 5, 1, 1, GUNMETAL); // skids
  b.box(-1, y - 2, 2, 5, 1, 1, GUNMETAL);
  b.box(1, y - 1, -3, 1, 1, 1, GUNMETAL);
  b.box(1, y - 1, 2, 1, 1, 1, GUNMETAL);
  if (p === 2) {
    muzzle(b, 3, y, -4, FLASH_W, FLASH_O);
    muzzle(b, 3, y, 2, FLASH_W, FLASH_O);
    muzzle(b, 5, y - 2, 0);
  }
};

/** Cyber Commandos: charcoal powered gear, realm-coloured shoulders and helmet, a glowing visor. */
const cyberCommando: TroopGen = (b, p) => {
  legs(b, p, ARMOUR);
  b.box(-1, 1, -1, 2, 2, 2, ARMOUR);
  b.decal('px', 1, -0.5, 1.4, 1, 1.2, CYAN);
  tinted(b, -1, 2, -2, 2, 2, 1); // shoulder pads
  tinted(b, -1, 2, 1, 2, 2, 1);
  tinted(b, -2, 1, -1, 1, 3, 2); // power pack
  b.box(-1, 3, -1, 2, 1, 2, ARMOUR);
  b.decal('px', 1, -1, 3.2, 2, 0.5, CYAN);
  tinted(b, -1, 4, -1, 2, 1, 2);
  b.box(-2, 4, 0, 1, 2, 1, GREY);
  const gy = p === 2 ? 2 : 1;
  b.box(1, gy, 1, 3, 1, 1, GUNMETAL);
  b.box(2, gy + 1, 1, 1, 1, 1, CYAN);
  if (p === 2) muzzle(b, 4, gy, 1, 0xffffff, CYAN);
};

/** Command vehicle: an eight-wheeled command post with a dish, aerials and the commander in the hatch. */
const commandVehicle: TroopGen = (b, p) => {
  rollingWheels(b, [-6, -3, 0, 3], p);
  b.box(-7, 1, -3, 13, 2, 6, TAN);
  b.box(6, 1, -3, 1, 1, 6, TAN_D);
  b.box(-6, 3, -3, 9, 2, 6, TAN); // command box
  tinted(b, -6, 5, -3, 9, 1, 6);
  tinted(b, 3, 3, -3, 2, 1, 6);
  b.decal('px', 5, -2, 3.2, 4, 0.7, GLASS);
  b.decal('pz', 3, -5, 3.4, 5, 1, CYAN);
  b.decal('nz', -3, -5, 3.4, 5, 1, CYAN);
  // satellite dish
  b.box(-4, 6, -1, 1, 2, 1, GREY_D);
  b.box(-5, 7, -3, 1, 4, 5, 0xe6e8ec);
  b.box(-4, 9, -1, 2, 1, 1, GREY_D);
  // commander in the hatch
  tinted(b, 0, 6, -1, 2, 2, 2);
  b.box(0, 8, -1, 2, 1, 2, TAN);
  face(b, 2, 8);
  if (p === 2) b.box(2, 7, 0, 3, 1, 1, TAN);
  b.box(-6, 6, 2, 1, 7, 1, GUNMETAL);
  tinted(b, -5, 10, 2, 4, 3, 1);
  b.box(-6, 13, 2, 1, 1, 1, 0xff4030);
};

export const INFORMATION = {
  infantry: mechInfantry,
  spear: antiArmour,
  archer: rocketBattery,
  skirmisher: droneOperator,
  cavalry: battleTank,
  horseArcher: attackHeli,
  guard: cyberCommando,
  general: commandVehicle,
};

export { quadcopter };

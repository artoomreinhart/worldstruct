// Civilian movers for tech ages 1..5 (all face +x): settlers, caravans, missionaries, refugees, pilgrims
// and ships. Tint = realm colour (faith colour for missionaries).
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { disc, person } from '../shapes';
import { barrel, crate, sack } from '../animals';
import { lorry } from './buildingsModern';
import { starship } from './buildingsStellar';
import { FOAM, GOLD, SKIN, car, crystal, paint, ring, smoke, solar, type VehicleSet } from './buildingsKit';

const SKIN2 = 0xb98560, TYRE = 0x1c1c22, IRON = 0x3a4046, SOOT = 0x2c2a2a, WOOD = 0x8a5d34, WOOD2 = 0x6b4426;
const BRASS = 0xc89a3c, CANVAS = 0xe8ddc0, WHITE = 0xf2f4f4, GREY = 0x8c949e, GLASS = 0x6cc0e4, DARKG = 0x303844;
const PEARL = 0xf4f4e8, AQUA = 0x3cc4c4, GLOW = 0x7cffe4, HULL = 0x424872, SILVER = 0xdce0f4, VIOLET = 0xa458ff;
const CYAN = 0x44d4ff, BEAM = 0xc4a4ff, CORE = 0xf8eeff, RED = 0xc4402e;

interface Walker { body: number; hat?: number; bodyTint?: number; hatTint?: number; head?: number }
function walker(b: VoxelBuilder, x: number, z: number, w: Walker, y = 0, tall = 2): void {
  person(b, x, z, { head: SKIN, ...w, legs: 1, tall }, y);
}

/** Standard on a pole with a tinted cloth flying behind it. */
function standard(b: VoxelBuilder, x: number, z: number, h: number, pole = WOOD2, w = 3, high = 4): void {
  b.box(x, 0, z, 1, h, 1, pole);
  b.box(x - w, h - high, z, w, high, 1, 0xffffff, 1);
  b.box(x, h, z, 1, 1, 1, GOLD);
}

function wake(b: VoxelBuilder, stern: number, bow: number, half: number): void {
  paint(b, -8, -half - 1, 2, 2 * half + 2, FOAM, 0.4);
  paint(b, stern, -half - 1, bow - stern, 0.6, FOAM, 0.4);
  paint(b, stern, half + 0.4, bow - stern, 0.6, FOAM, 0.4);
}

/** Pointed hull from x=-7 to x=7, `half` wide on each side. */
function shipHull(b: VoxelBuilder, half: number, low: number, high: number, h = 2): void {
  b.box(-7, 0, -half + 1, 1, h + 1, 2 * half - 2, low);
  b.box(-6, 0, -half, 10, 1, 2 * half, low);
  b.box(-6, 1, -half, 10, h, 2 * half, high);
  b.box(4, 0, -half + 1, 2, h + 1, 2 * half - 2, high);
  b.box(6, 1, -1, 1, h, 2, high);
  b.box(7, h, -1, 1, 1, 2, high);
}

// ------------------------------------------------------------------------------------------------
// Industrial: steam
// ------------------------------------------------------------------------------------------------

/** Spoked wheels on both flanks of a vehicle body spanning z0..z0+width. */
function wheels(b: VoxelBuilder, x: number, z0: number, width: number, size = 2, y = 0): void {
  b.box(x, y, z0 - 1, size, size, 1, TYRE);
  b.box(x, y, z0 + width, size, size, 1, TYRE);
}

function steamTractor(b: VoxelBuilder, x: number, z: number): void {
  wheels(b, x, z, 3, 3); wheels(b, x + 5, z, 3, 2);
  b.box(x + 2, 1, z, 6, 3, 3, 0x2e5a44);
  b.box(x + 3, 1, z, 1, 3, 3, BRASS);
  b.box(x, 2, z, 2, 2, 3, 0x2e5a44);
  b.box(x, 4, z, 1, 3, 1, IRON); b.box(x, 4, z + 2, 1, 3, 1, IRON);
  b.box(x - 1, 7, z, 4, 1, 3, 0xffffff, 0.85);
  b.box(x + 6, 4, z + 1, 1, 4, 1, SOOT);
  smoke(b, x + 3, 8, z, 2);
}

const settler1: Gen = (b) => {
  // covered wagon hauled by a traction engine
  wheels(b, -7, -5, 5); wheels(b, -3, -5, 5);
  b.box(-8, 1, -5, 7, 2, 5, WOOD);
  b.box(-7, 3, -5, 5, 3, 5, 0xffffff, 0.8);
  b.box(-6, 6, -4, 3, 1, 3, CANVAS);
  b.decal('px', -2, -4, 3, 3, 2, 0x5a4a34);
  b.box(-1, 2, -3, 1, 1, 1, IRON);
  steamTractor(b, 0, -4);
  walker(b, 2, 3, { body: 0x5a6a4a, hat: 0x3a3028 });
  walker(b, -3, 4, { body: 0x8a4a3a, hat: 0x2a2420 });
  b.box(-4, 2, 4, 1, 2, 2, 0xb89868);
  sack(b, -7, 3);
};

const caravan1: Gen = (b) => {
  // a goods train on its own stretch of track
  paint(b, -8, -2.5, 16, 0.6, 0x9aa0a8, 0.1); paint(b, -8, 1.9, 16, 0.6, 0x9aa0a8, 0.1);
  for (let x = -8; x < 8; x += 3) paint(b, x, -3, 1, 6, WOOD2, 0.05);
  const wagon = (x: number, load: number, tint: number): void => {
    b.box(x, 0, -2, 1, 1, 4, TYRE); b.box(x + 3, 0, -2, 1, 1, 4, TYRE);
    b.box(x, 1, -2, 4, 2, 4, WOOD);
    b.box(x, 3, -2, 4, 2, 4, load, tint);
  };
  wagon(-8, 0xb89868, 0);
  wagon(-3, 0xffffff, 0.9);
  b.box(2, 0, -2, 1, 2, 4, TYRE); b.box(4, 0, -2, 1, 2, 4, TYRE); b.box(6, 0, -2, 1, 2, 4, RED);
  b.box(2, 2, -2, 6, 1, 4, IRON);
  b.box(2, 3, -2, 2, 4, 4, 0xffffff, 0.7);
  b.box(2, 7, -2, 3, 1, 4, SOOT);
  b.box(4, 3, -1, 4, 3, 2, SOOT);
  b.box(5, 3, -1, 1, 3, 2, BRASS);
  b.box(6, 6, -1, 1, 3, 2, SOOT); b.box(6, 9, -1, 2, 1, 2, SOOT);
  smoke(b, 3, 10, -1, 2);
};

const missionary1: Gen = (b) => {
  walker(b, -1, -1, { body: 0x2c2a30, hat: SOOT }, 0, 4);
  b.box(-1, 4, -1, 2, 1, 2, 0xffffff, 1); // sash in the faith's colour
  standard(b, 4, 0, 12, IRON, 3, 5);
  // handcart of tracts and a lantern
  b.box(-6, 1, 2, 4, 1, 3, WOOD); b.box(-5, 0, 1, 2, 2, 1, TYRE); b.box(-5, 0, 5, 2, 2, 1, TYRE);
  b.box(-6, 2, 2, 3, 2, 3, 0xd8c8a0); b.box(-6, 4, 2, 3, 1, 3, 0xffffff, 0.8);
  walker(b, -4, -5, { body: 0x5a5058, hat: 0x2a2420 });
  b.box(-2, 3, -4, 1, 1, 1, 0xf8cc54);
};

const refugee1: Gen = (b) => {
  walker(b, 3, -4, { body: 0x6a5e52, hat: 0x3a3028 });
  walker(b, 1, 2, { body: 0x5a5048, head: SKIN2 });
  b.box(0, 2, 2, 1, 2, 2, 0xa8885a);
  walker(b, 4, 3, { body: 0x7a6a58 }, 0, 1);
  // overloaded handcart
  b.box(-6, 2, -3, 6, 1, 5, WOOD);
  b.box(-4, 0, -4, 3, 3, 1, WOOD2); b.box(-4, 0, 2, 3, 3, 1, WOOD2);
  b.box(0, 2, -1, 2, 1, 1, WOOD2);
  sack(b, -6, -3, 3, 0xc4b088); sack(b, -4, -1, 3, 0xa89870);
  crate(b, -3, -3, 3); barrel(b, -6, 0, 3);
  b.box(-5, 5, -2, 3, 1, 3, 0xffffff, 0.7);
  walker(b, -7, 4, { body: 0x8a7a64, hat: 0x5a4a3a });
};

const pilgrim1: Gen = (b) => {
  const one = (x: number, z: number, coat: number): void => {
    walker(b, x, z, { body: coat, hat: 0xffffff, hatTint: 1 }, 0, 3);
    b.box(x + 2, 0, z, 1, 6, 1, WOOD2);
    b.box(x + 2, 6, z, 1, 1, 1, 0xf8cc54);
    b.box(x - 1, 2, z, 1, 2, 2, 0xb89868);
  };
  one(2, -3, 0x4a4450);
  one(-2, 2, 0x6a5446);
  one(-6, -4, 0x445464);
  standard(b, 5, 3, 9, IRON, 3, 3);
};

const ship1: Gen = (b, { variant }) => {
  if (variant % 2 === 0) {
    // paddle steamer
    shipHull(b, 3, SOOT, 0x8c3228, 1);
    b.box(-6, 2, -3, 11, 1, 6, 0xb08850);
    for (const z of [-5, 3]) { b.box(-3, 0, z, 5, 3, 2, 0xe8e0cc); b.box(-2, 3, z, 3, 1, 2, 0xffffff, 1); }
    b.box(-5, 3, -2, 7, 2, 4, 0xe8e0cc); b.decal('pz', 2, -4, 3.4, 5, 1, 0x34404c);
    b.box(-4, 5, -2, 5, 1, 4, WOOD);
    b.box(-1, 6, -1, 2, 6, 2, 0xffffff, 1); b.box(-1, 12, -1, 2, 1, 2, SOOT);
    smoke(b, -4, 13, -1, 2);
    b.box(4, 3, 0, 1, 7, 1, WOOD2); b.box(5, 8, 0, 2, 2, 1, 0xffffff, 1);
    wake(b, -7, 6, 5);
  } else {
    // iron screw steamer with two funnels and auxiliary masts
    shipHull(b, 3, RED, IRON, 2);
    b.box(-6, 3, -3, 11, 1, 6, 0xb08850);
    b.box(-4, 4, -2, 6, 2, 4, 0xe8e0cc); b.decal('pz', 2, -3, 4.4, 4, 1, 0x34404c);
    for (const x of [-3, 0]) { b.box(x, 6, -1, 2, 4, 2, 0xffffff, 1); b.box(x, 10, -1, 2, 1, 2, SOOT); }
    smoke(b, -5, 11, -1, 2);
    for (const [x, h] of [[-6, 9], [4, 11]]) { b.box(x, 4, 0, 1, h, 1, WOOD2); b.box(x, 4 + h - 3, -2, 1, 1, 5, WOOD2); }
    b.box(5, 7, 0, 1, 3, 1, CANVAS);
    wake(b, -6, 6, 3);
  }
};

// ------------------------------------------------------------------------------------------------
// Modern: internal combustion
// ------------------------------------------------------------------------------------------------

const settler2: Gen = (b) => {
  // removal coach with luggage on the roof, and a loaded pickup
  for (const x of [-7, -2]) wheels(b, x, -5, 4);
  b.box(-8, 1, -5, 9, 4, 4, 0xeee2c4);
  b.box(-8, 2, -5, 9, 1, 4, 0xffffff, 1);
  b.decal('pz', -1, -7, 3.2, 7, 1.4, 0x36536e); b.decal('nz', -5, -7, 3.2, 7, 1.4, 0x36536e); b.decal('px', 1, -5, 3, 4, 1.6, 0x36536e);
  b.box(-7, 5, -4, 3, 1, 2, 0x8a5a30); b.box(-3, 5, -4, 3, 2, 2, 0x5a6a48); b.box(-5, 5, -4, 2, 1, 3, 0xc4ac7c);
  car(b, 3, -4, 0x4a8ac8);
  b.box(3, 3, -4, 1, 2, 3, 0xc4ac7c);
  car(b, -3, 3, 0xc4ac7c);
  walker(b, 4, 3, { body: 0x6a8a4a, hat: 0xc8a050 });
  walker(b, -6, 4, { body: 0x3c5a8a });
};

const caravan2: Gen = (b) => {
  lorry(b, -3, -5, RED, 0xffffff, 10, 0, 0.9);
  lorry(b, -8, 2, 0x2e6cb4, 0xd8d4c8, 10);
  b.decal('pz', 5, -7, 3, 5, 1, 0xffffff, 1);
};

const missionary2: Gen = (b) => {
  // outreach van with a loudspeaker
  for (const x of [-7, -3]) wheels(b, x, -5, 4);
  b.box(-8, 1, -5, 7, 4, 4, WHITE);
  b.box(-1, 1, -5, 2, 2, 4, WHITE); b.box(-1, 3, -5, 1, 2, 4, 0x36536e);
  b.box(-8, 2, -5, 8, 1, 4, 0xffffff, 1);
  b.box(-6, 5, -4, 1, 1, 2, GREY); b.box(-6, 6, -4, 3, 2, 2, GREY); b.box(-3, 6, -4, 1, 2, 2, DARKG);
  walker(b, 1, 1, { body: 0x38323e, hat: 0x38323e }, 0, 3);
  b.box(1, 3, 1, 2, 1, 2, 0xffffff, 1);
  standard(b, 6, 2, 12, GREY, 3, 5);
  walker(b, -4, 3, { body: 0x8a7a5a, hat: 0x6a5a3a });
};

const refugee2: Gen = (b) => {
  // pickup piled with mattresses and furniture
  car(b, -7, -4, 0x7a6e60);
  b.box(-8, 1, -4, 3, 2, 3, 0x6a6056); wheels(b, -8, -4, 3, 1);
  b.box(-8, 3, -4, 3, 2, 3, 0xd8d0c0); b.box(-8, 5, -4, 4, 1, 3, 0x6a8ab0); b.box(-7, 6, -3, 2, 2, 2, 0x8a5a30);
  b.box(-6, 4, -4, 5, 1, 3, 0xc88860);
  walker(b, 1, -3, { body: 0x6a5e52, hat: 0x3a3028 });
  walker(b, 3, 1, { body: 0x58606a, head: SKIN2 });
  b.box(2, 2, 1, 1, 2, 2, 0x3c5a48);
  walker(b, -1, 3, { body: 0x7a5a4a }, 0, 1);
  walker(b, -5, 3, { body: 0x5a5048 });
  b.box(-6, 2, 3, 1, 3, 2, 0xffffff, 0.8);
  b.box(5, 0, 4, 2, 2, 2, 0x8a6a42);
};

const pilgrim2: Gen = (b) => {
  // pilgrimage coach and walkers with packs
  for (const x of [-7, -2]) wheels(b, x, -5, 4);
  b.box(-8, 1, -5, 10, 4, 4, 0xf0ece0);
  b.box(-8, 5, -5, 10, 1, 4, 0xffffff, 1);
  b.decal('pz', -1, -7, 3, 8, 1.4, 0x36536e); b.decal('nz', -5, -7, 3, 8, 1.4, 0x36536e); b.decal('px', 2, -5, 3, 4, 1.4, 0x36536e);
  for (const [x, z, c] of [[3, 1, 0x4a5a6a], [-1, 3, 0x6a5a48], [-6, 2, 0x3c6c4c]]) {
    walker(b, x, z, { body: c, hat: 0xffffff, hatTint: 1 });
    b.box(x - 1, 2, z, 1, 3, 2, 0xc4783c);
  }
  standard(b, 7, 3, 9, GREY, 3, 3);
};

const ship2: Gen = (b, { variant }) => {
  if (variant % 2 === 0) {
    // dry-cargo freighter
    shipHull(b, 3, RED, 0x2c3038, 2);
    b.box(-6, 3, -3, 11, 1, 6, 0x8c7c68);
    b.box(-6, 4, -3, 3, 4, 6, WHITE); b.decal('pz', 3, -6, 6, 3, 1, 0x36536e); b.decal('px', -3, -3, 6, 6, 1, 0x36536e);
    b.box(-6, 8, -2, 2, 1, 4, GREY);
    b.box(-5, 9, -1, 2, 3, 2, 0xffffff, 1); b.box(-5, 12, -1, 2, 1, 2, SOOT);
    for (const [x, c] of [[-2, 0xc4ac7c], [1, 0x3c8c54]]) { b.box(x, 4, -2, 2, 1, 4, c); b.box(x, 5, -2, 2, 1, 2, 0xd88028); }
    b.box(3, 4, 0, 1, 6, 1, 0xeeb420); b.box(0, 9, 0, 3, 1, 1, 0xeeb420);
    wake(b, -7, 6, 3);
  } else {
    // ocean liner
    shipHull(b, 3, RED, 0x24282e, 2);
    b.box(-6, 3, -3, 11, 2, 6, WHITE); b.decal('pz', 3, -5, 3.6, 9, 0.7, 0x36536e); b.decal('nz', -3, -5, 3.6, 9, 0.7, 0x36536e);
    b.box(-5, 5, -2, 9, 2, 4, WHITE); b.decal('pz', 2, -4, 5.6, 7, 0.7, 0x36536e); b.decal('nz', -2, -4, 5.6, 7, 0.7, 0x36536e);
    for (const x of [-4, -1, 2]) { b.box(x, 7, -1, 2, 3, 2, 0xffffff, 1); b.box(x, 10, -1, 2, 1, 2, SOOT); }
    smoke(b, -6, 11, -1, 1, 0xd8d8d8);
    b.box(5, 3, 0, 1, 7, 1, GREY);
    wake(b, -7, 6, 3);
  }
};

// ------------------------------------------------------------------------------------------------
// Information: electric
// ------------------------------------------------------------------------------------------------

function smallDrone(b: VoxelBuilder, x: number, y: number, z: number): void {
  b.box(x, y, z, 2, 1, 2, WHITE);
  for (const [dx, dz] of [[-1, -1], [2, -1], [-1, 2], [2, 2]]) b.box(x + dx, y + 1, z + dz, 1, 1, 1, DARKG);
  b.decal('pz', z + 2, x, y, 2, 1, 0x40f0a8);
}

/** Smooth electric van facing +x, 7 long and 4 wide. */
function eVan(b: VoxelBuilder, x: number, z: number, body = WHITE, tint = 0): void {
  wheels(b, x + 1, z, 4, 1); wheels(b, x + 5, z, 4, 1);
  b.box(x, 1, z, 6, 3, 4, body, tint);
  b.box(x + 6, 1, z, 1, 2, 4, body, tint);
  b.box(x + 5, 3, z, 1, 1, 4, GLASS);
  b.decal('pz', z + 4, x + 1, 2, 4, 1, GLASS); b.decal('nz', z, x + 1, 2, 4, 1, GLASS);
}

const settler3: Gen = (b) => {
  eVan(b, 0, -5);
  b.decal('pz', -1, 1, 1, 5, 0.7, 0xffffff, 1);
  // towed module with its own solar roof
  wheels(b, -6, -5, 4, 1);
  b.box(-8, 1, -5, 7, 4, 4, WHITE); b.box(-8, 2, -5, 7, 1, 4, 0xffffff, 1);
  solar(b, -8, 5, -5, 7, 2);
  b.box(-1, 1, -3, 1, 1, 1, GREY);
  eVan(b, -6, 2, 0x3c7ab8);
  walker(b, 3, 3, { body: 0x38a078, head: SKIN });
  smallDrone(b, 3, 8, -1);
};

const caravan3: Gen = (b) => {
  // autonomous articulated lorry with two containers
  for (const x of [-8, -5, -1, 2]) wheels(b, x, -4, 4, 1);
  b.box(-8, 1, -4, 12, 1, 4, DARKG);
  b.box(-8, 2, -4, 5, 4, 4, 0xffffff, 1);
  b.box(-2, 2, -4, 5, 4, 4, 0xe08a28);
  for (const x of [-7, -5, -1, 1]) { b.decal('pz', 0, x, 2, 0.6, 4, 0x2c323a); b.decal('nz', -4, x, 2, 0.6, 4, 0x2c323a); }
  wheels(b, 5, -4, 4, 2);
  b.box(4, 1, -4, 4, 4, 4, WHITE); b.box(7, 3, -4, 1, 2, 4, GLASS); b.decal('px', 8, -4, 1.5, 4, 0.6, 0x48c8ff);
  eVan(b, -5, 3, 0xd8e0e6);
  smallDrone(b, 3, 9, 1);
};

const missionary3: Gen = (b) => {
  walker(b, -1, -1, { body: 0xe8ecf0, hat: 0xffffff, hatTint: 1 }, 0, 3);
  b.box(-1, 3, -1, 2, 1, 2, 0xffffff, 1);
  // a drone holds a projected banner
  smallDrone(b, 2, 12, -1);
  b.box(2, 5, 0, 4, 6, 1, 0xffffff, 0.9);
  b.decal('pz', 1, 3, 7, 2, 2, 0xf8ffff); b.decal('nz', 0, 3, 7, 2, 2, 0xf8ffff);
  b.box(3, 11, 0, 1, 1, 1, 0x48c8ff);
  walker(b, -5, 2, { body: 0x3c7ab8 });
  b.box(-3, 2, 2, 1, 2, 2, DARKG);
  car(b, -7, -6, WHITE);
};

const refugee3: Gen = (b) => {
  const c = [0x5c6470, 0x6a5e52, 0x44564c, 0x705864];
  const pos: [number, number][] = [[4, -4], [1, 1], [-4, 3], [5, 4]];
  pos.forEach(([x, z], i) => {
    walker(b, x, z, { body: c[i], head: i % 2 ? SKIN2 : SKIN }, 0, i === 3 ? 1 : 2);
    b.box(x - 2, 0, z, 1, 1, 1, TYRE); b.box(x - 2, 1, z, 1, 2, 2, [0xc4402e, 0x2e78c0, 0x38a060, 0xe08a28][i]);
  });
  car(b, -7, -4, 0x8c949e);
  b.box(-6, 4, -4, 3, 2, 3, 0x8a6a42); b.box(-7, 3, -4, 1, 2, 3, 0xffffff, 0.8);
};

const pilgrim3: Gen = (b) => {
  const rider = (x: number, z: number, coat: number): void => {
    b.box(x - 1, 0, z, 1, 1, 1, TYRE); b.box(x + 2, 0, z, 1, 1, 1, TYRE);
    b.box(x - 1, 1, z, 4, 1, 1, GREY);
    b.box(x + 2, 2, z, 1, 3, 1, DARKG);
    walker(b, x - 1, z, { body: coat, hat: 0xffffff, hatTint: 1 }, 2);
    b.box(x - 2, 4, z, 1, 6, 1, WHITE); b.box(x - 4, 7, z, 2, 3, 1, 0xffffff, 1);
  };
  rider(3, -4, 0x2e78c0);
  rider(-1, 1, 0xe8ecf0);
  rider(-3, -5, 0x38a060);
  smallDrone(b, 3, 8, 3);
  walker(b, 4, 4, { body: 0x5c6470, hat: 0xffffff, hatTint: 1 });
};

const ship3: Gen = (b, { variant }) => {
  if (variant % 2 === 0) {
    // container ship
    shipHull(b, 4, RED, 0x1e4c7c, 2);
    b.box(-6, 3, -4, 10, 1, 8, DARKG);
    b.box(-6, 4, -4, 2, 6, 8, WHITE); b.decal('px', -4, -4, 8, 8, 1, 0x36536e);
    b.box(-6, 10, -2, 2, 1, 4, 0xffffff, 1);
    const cols = [0xd0483a, 0x2e78c0, 0x38a060, 0xe08a28, 0xdce4ea];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = -3 + i * 2, z = -4 + j * 2, h = 1 + ((i * 3 + j * 5) % 3);
      for (let k = 0; k < h; k++) b.box(x, 4 + k * 2, z, 2, 2, 2, cols[(i + j * 2 + k) % 5], (i + j + k) % 6 === 0 ? 1 : 0);
    }
    wake(b, -7, 6, 4);
  } else {
    // survey and gas carrier with spherical tanks
    shipHull(b, 3, 0x24282e, WHITE, 2);
    b.decal('pz', 3, -6, 1.8, 10, 0.8, 0xffffff, 1); b.decal('nz', -3, -6, 1.8, 10, 0.8, 0xffffff, 1);
    for (const x of [-1, 4]) { disc(b, x, 3, 0, 2, 1, GREY); disc(b, x, 4, 0, 3, 2, 0xd8e0e6); disc(b, x, 6, 0, 2, 1, WHITE); }
    b.box(-6, 3, -3, 3, 5, 6, WHITE); b.decal('px', -3, -3, 6, 6, 1, GLASS); b.decal('pz', 3, -6, 6, 3, 1, GLASS);
    disc(b, -5, 8, 0, 2, 1, DARKG); disc(b, -5, 9, 0, 1, 2, WHITE);
    b.box(6, 3, 0, 1, 6, 1, GREY); b.box(6, 9, 0, 1, 1, 1, 0x40f0a8);
    wake(b, -7, 6, 3);
  }
};

// ------------------------------------------------------------------------------------------------
// Fusion: hovering on a cushion of light
// ------------------------------------------------------------------------------------------------

/** Rounded hover pod, `len` long along x and 4 wide, with a glowing skirt. */
function pod(b: VoxelBuilder, x: number, z: number, len: number, y = 1, h = 3, tintBand = true): void {
  b.box(x + 1, y, z + 1, len - 2, 1, 2, GLOW);
  b.box(x, y + 1, z, len, 1, 4, tintBand ? 0xffffff : AQUA, tintBand ? 0.9 : 0);
  b.box(x, y + 2, z, len, h - 2, 4, PEARL);
  b.box(x + 1, y + h, z + 1, len - 2, 1, 2, PEARL);
}

const settler4: Gen = (b) => {
  pod(b, -2, -5, 10, 1, 4);
  b.box(5, 4, -4, 2, 2, 2, AQUA);
  b.box(-1, 6, -5, 4, 1, 4, 0x58c058); b.box(0, 7, -4, 2, 2, 2, 0x44b44c);
  pod(b, -8, -4, 5, 1, 3, false);
  b.box(-3, 2, -3, 1, 1, 1, GLOW);
  pod(b, -6, 3, 6, 1, 3);
  walker(b, 3, 3, { body: PEARL, hat: 0xffffff, hatTint: 1 });
  walker(b, 5, 1, { body: AQUA });
};

const caravan4: Gen = (b) => {
  pod(b, -8, -2, 5, 2, 4, false); pod(b, -2, -2, 5, 2, 4);
  pod(b, 4, -2, 4, 2, 3);
  b.box(6, 4, -1, 2, 1, 2, AQUA); b.box(6, 4, -2, 1, 1, 4, AQUA);
  b.box(-3, 3, -1, 1, 1, 2, GLOW); b.box(3, 3, -1, 1, 1, 2, GLOW);
  b.box(-6, 6, -1, 2, 2, 2, 0xffd468); b.box(0, 6, -1, 2, 2, 2, 0x7cd45c);
  paint(b, -8, -1, 16, 2, GLOW, 0.1);
};

const missionary4: Gen = (b) => {
  disc(b, -1, 0, 0, 3, 1, GLOW);
  disc(b, -1, 1, 0, 3, 1, PEARL);
  walker(b, -2, -1, { body: PEARL, hat: PEARL }, 2, 4);
  b.box(-2, 3, -1, 2, 1, 2, 0xffffff, 1); b.box(-2, 6, -1, 2, 1, 2, 0xffffff, 1);
  b.box(3, 2, 0, 1, 10, 1, PEARL);
  ring(b, 4, 14, 0, 3, 1, 0xffffff, 1);
  b.box(3, 13, -1, 2, 2, 2, GLOW);
  b.box(4, 5, 0, 3, 6, 1, 0xffffff, 0.95);
  walker(b, -6, 3, { body: AQUA, hat: PEARL });
};

const refugee4: Gen = (b) => {
  // hover sled of salvaged goods
  b.box(-6, 0, -3, 6, 1, 3, 0x4ca898);
  b.box(-7, 1, -4, 8, 1, 5, 0xc4ccc0);
  b.box(-6, 2, -4, 3, 2, 3, 0x8a7a64); b.box(-3, 2, -2, 3, 3, 3, 0xa89870); b.box(-5, 4, -3, 2, 1, 2, 0xffffff, 0.8);
  b.box(1, 2, -2, 2, 1, 1, GREY);
  for (const [x, z, c] of [[3, -3, 0x7a8478], [1, 2, 0x687068], [-4, 3, 0x8a8474], [5, 3, 0x60685c]]) walker(b, x, z, { body: c });
  b.box(0, 3, 2, 1, 2, 2, 0xa8885a);
};

const pilgrim4: Gen = (b) => {
  const rider = (x: number, z: number, robe: number): void => {
    disc(b, x + 1, 0, z + 1, 2, 1, GLOW);
    walker(b, x, z, { body: robe, hat: 0xffffff, hatTint: 1 }, 1, 3);
    b.box(x + 2, 3, z, 1, 6, 1, PEARL);
    b.box(x + 2, 9, z, 2, 2, 2, 0xffd468);
  };
  rider(2, -4, PEARL);
  rider(-2, 2, AQUA);
  rider(-6, -3, 0xe8d8f0);
  b.box(5, 0, 2, 1, 11, 1, PEARL); b.box(2, 6, 2, 3, 5, 1, 0xffffff, 1);
};

const ship4: Gen = (b, { variant }) => {
  if (variant % 2 === 0) {
    // heavy hovercraft with ducted fans
    b.box(-6, 0, -4, 12, 1, 8, GLOW);
    b.box(-7, 1, -4, 14, 1, 8, 0x3c5c68);
    b.box(-7, 2, -3, 12, 2, 6, PEARL); b.box(5, 2, -2, 2, 1, 4, PEARL);
    b.box(-7, 3, -3, 12, 1, 6, 0xffffff, 0.9);
    b.box(-3, 4, -2, 7, 2, 4, PEARL); b.decal('px', 4, -2, 4.5, 4, 1, AQUA); b.decal('pz', 2, -2, 4.5, 5, 1, AQUA);
    disc(b, 0, 6, 0, 2, 1, AQUA);
    for (const z of [-4, 2]) { ring(b, -5, 4, z + 1, 2, 4, PEARL); b.box(-6, 5, z, 2, 2, 2, GLOW); }
    wake(b, -7, 6, 4);
  } else {
    // clipper with rigid solar sails
    shipHull(b, 2, GLOW, PEARL, 2);
    b.box(-5, 3, -1, 8, 1, 2, AQUA);
    for (const [x, h] of [[-3, 11], [2, 14]]) {
      b.box(x, 3, 0, 1, h + 2, 1, PEARL);
      for (let i = 0; i < h; i++) {
        const w = Math.max(1, Math.round(4 * Math.sin((Math.PI * (i + 1.5)) / (h + 2))));
        b.box(x - w, 5 + i, 0, w, 1, 1, i % 3 === 0 ? PEARL : 0xffffff, i % 3 === 0 ? 0 : 1);
      }
    }
    b.box(2, 19, 0, 1, 1, 1, GLOW);
    wake(b, -7, 6, 2);
  }
};

// ------------------------------------------------------------------------------------------------
// Stellar: gravitics
// ------------------------------------------------------------------------------------------------

const settler5: Gen = (b) => {
  // a colony lander drifting above its people
  for (const x of [-4, 2]) { b.box(x, 0, -3, 2, 1, 2, VIOLET); b.box(x, 1, -2, 1, 5, 1, BEAM); }
  b.box(-7, 6, -5, 12, 3, 6, HULL);
  b.box(5, 6, -4, 2, 2, 4, SILVER); b.box(7, 6, -3, 1, 1, 2, SILVER);
  b.box(-8, 7, -4, 1, 1, 4, CYAN);
  b.box(-7, 7, -5, 12, 1, 6, 0xffffff, 1);
  b.box(-5, 9, -4, 8, 2, 4, SILVER); b.decal('px', 3, -4, 9.5, 4, 1, CYAN);
  b.box(-3, 11, -3, 4, 1, 2, VIOLET);
  walker(b, 2, 3, { body: SILVER, hat: 0xffffff, hatTint: 1 });
  walker(b, -3, 4, { body: HULL, hat: SILVER });
  b.box(-7, 1, 3, 3, 2, 3, HULL); b.decal('pz', 6, -7, 1.5, 3, 1, CYAN); b.box(-6, 0, 4, 1, 1, 1, CYAN);
};

const caravan5: Gen = (b) => {
  // gravity-linked freighter train
  const barge = (x: number, len: number, col: number, tint: number): void => {
    b.box(x + 1, 1, -1, len - 2, 1, 2, CYAN);
    b.box(x, 3, -2, len, 2, 4, HULL);
    b.box(x, 5, -2, len, 2, 4, col, tint);
    b.box(x, 7, -2, len, 1, 4, SILVER);
  };
  barge(-8, 4, 0x58d870, 0);
  barge(-3, 4, 0xffffff, 1);
  b.box(-4, 4, -1, 1, 1, 2, BEAM); b.box(1, 4, -1, 1, 1, 2, BEAM);
  starship(b, 1, 4, -2, 7, SILVER, VIOLET);
  crystal(b, -6, 9, 0, 1, 0xf8cc60, 0, CORE);
  paint(b, -8, -1, 16, 2, VIOLET, 0.1);
};

const missionary5: Gen = (b) => {
  disc(b, -1, 0, 0, 3, 1, VIOLET);
  b.box(-2, 1, -1, 1, 2, 1, BEAM);
  walker(b, -2, -1, { body: SILVER, hat: CORE }, 3, 4);
  b.box(-2, 4, -1, 2, 1, 2, 0xffffff, 1);
  ring(b, -1, 13, 0, 3, 1, 0xffffff, 1);
  // a standard of hard light
  b.box(3, 4, 0, 4, 9, 1, 0xffffff, 1);
  b.box(3, 14, 0, 4, 1, 1, SILVER); b.box(3, 2, 0, 4, 1, 1, SILVER);
  b.decal('pz', 1, 4, 7, 2, 3, CORE); b.decal('nz', 0, 4, 7, 2, 3, CORE);
  crystal(b, -5, 6, 3, 1, 0xffffff, 1, CORE);
  walker(b, -6, 3, { body: HULL, hat: SILVER });
};

const refugee5: Gen = (b) => {
  // grav pallet of salvage
  b.box(-5, 0, -2, 4, 1, 2, 0x7c5cb0);
  b.box(-7, 3, -4, 8, 1, 5, 0x7c80a0);
  b.box(-6, 4, -4, 3, 3, 3, 0x6c6478); b.box(-3, 4, -2, 3, 2, 3, 0x8c7c70); b.box(-5, 7, -3, 2, 1, 2, 0xffffff, 0.8);
  for (const [x, z, c] of [[3, -3, 0x6c6c84], [1, 2, 0x5c5c70], [-4, 3, 0x787088], [5, 3, 0x646478]]) walker(b, x, z, { body: c });
  b.box(2, 3, -2, 2, 1, 1, SILVER);
  b.box(0, 3, 2, 1, 2, 2, 0x8a7a64);
};

const pilgrim5: Gen = (b) => {
  const capsule = (x: number, z: number, y: number): void => {
    b.box(x + 1, 0, z + 1, 2, 1, 2, CYAN);
    b.box(x, y, z, 4, 2, 4, SILVER);
    b.box(x, y + 2, z, 4, 1, 4, HULL);
    b.box(x + 1, y + 3, z + 1, 2, 2, 2, CORE);
    ring(b, x + 2, y + 6, z + 2, 3, 1, 0xffffff, 1);
  };
  capsule(2, -6, 3);
  capsule(-7, -3, 5);
  walker(b, -1, 3, { body: SILVER, hat: 0xffffff, hatTint: 1 }, 0, 3);
  walker(b, 4, 2, { body: HULL, hat: 0xffffff, hatTint: 1 }, 0, 3);
  b.box(6, 0, 5, 1, 10, 1, SILVER); b.box(3, 6, 5, 3, 4, 1, 0xffffff, 1);
};

const ship5: Gen = (b, { variant }) => {
  paint(b, -6, -3, 12, 6, 0x8cc8f8, 0.2);
  if (variant % 2 === 0) {
    // starship skimming above the sea
    b.box(-6, 1, -1, 1, 3, 2, BEAM); b.box(3, 1, -1, 1, 3, 2, BEAM);
    b.box(-7, 4, -3, 10, 2, 6, HULL);
    b.box(3, 4, -2, 3, 2, 4, SILVER); b.box(6, 4, -1, 2, 1, 2, SILVER);
    b.box(-8, 4, -2, 1, 2, 4, CYAN);
    b.box(-6, 6, -2, 8, 1, 4, SILVER);
    b.box(-4, 7, -1, 4, 1, 2, VIOLET);
    for (const z of [-7, 5]) { b.box(-7, 4, z, 5, 1, 2, 0xffffff, 1); b.box(-6, 4, z < 0 ? z + 2 : z - 2, 5, 1, 2, HULL); b.box(-8, 4, z, 1, 1, 2, CYAN); }
    b.box(-6, 7, 0, 2, 4, 1, 0xffffff, 1);
  } else {
    // ring ship: a hub inside a spinning halo
    b.box(-1, 1, -1, 2, 3, 2, BEAM);
    disc(b, 0, 4, 0, 3, 2, HULL);
    disc(b, 0, 6, 0, 3, 1, SILVER);
    disc(b, 0, 7, 0, 2, 2, VIOLET);
    ring(b, 0, 5, 0, 7, 1, 0xffffff, 1, 2);
    ring(b, 0, 6, 0, 7, 1, SILVER, 0, 1);
    b.box(-6, 5, -1, 12, 1, 2, HULL); b.box(-1, 5, -6, 2, 1, 12, HULL);
    b.box(0, 9, 0, 1, 4, 1, SILVER); b.box(0, 13, 0, 1, 1, 1, CYAN);
  }
};

export const VEHICLES: VehicleSet[] = [
  { settler: settler1, caravan: caravan1, missionary: missionary1, refugee: refugee1, pilgrim: pilgrim1, ship: ship1 },
  { settler: settler2, caravan: caravan2, missionary: missionary2, refugee: refugee2, pilgrim: pilgrim2, ship: ship2 },
  { settler: settler3, caravan: caravan3, missionary: missionary3, refugee: refugee3, pilgrim: pilgrim3, ship: ship3 },
  { settler: settler4, caravan: caravan4, missionary: missionary4, refugee: refugee4, pilgrim: pilgrim4, ship: ship4 },
  { settler: settler5, caravan: caravan5, missionary: missionary5, refugee: refugee5, pilgrim: pilgrim5, ship: ship5 },
];

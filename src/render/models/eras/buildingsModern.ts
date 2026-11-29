// Tech age 2, Modern: green suburbs, poured-concrete blocks with ribbon windows, asphalt, striped
// chimneys, trucks and cranes. Ownership shows on pitched roofs, parapet bands, signs and flags.
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { cone, disc, dome, flag, gable, hip, person, steppedPyramid } from '../shapes';
import { cow, horse, sheep } from '../animals';
import {
  CROPS, DARK, FLEECE, GOLD, LEAF, LEAF2, SKIN, block, car, container, door, field, fins, hoop, lattice,
  mast, onFace, paint, panes, profile, ribbon, ribbons, ring, smoke, tree, waterPatch, type EraSet,
} from './buildingsKit';

const CONC = 0xcbc7ba, CONC2 = 0xa9a69c, CONC3 = 0x87857e, CREAM = 0xeee2c4, WHITE = 0xf2efe6, WIN = 0x36536e;
const LIT = 0xfade84, ASPHALT = 0x4b4e55, LINE = 0xecd24c, METAL = 0x939ca4, METAL2 = 0x747c86, RED = 0xc4402e;
const YELLOW = 0xeeb420, LAWN = 0x72b446, TYRE = 0x1c1c22, OLIVE = 0x6c7242, OLIVE2 = 0x565c34, TAN = 0xc4ac7c;
const TERRA = 0xb4745a;

const asphalt = (b: VoxelBuilder, x = -8, z = -8, w = 16, d = 16): void => paint(b, x, z, w, d, ASPHALT);
const lawn = (b: VoxelBuilder): void => paint(b, -8, -8, 16, 16, LAWN);

/** Truck facing +x: cab plus a box body. `len` is the total length. */
export function lorry(b: VoxelBuilder, x: number, z: number, cab: number, cargo: number, len = 8, y = 0, cargoTint = 0): void {
  for (const u of [0, 2, len - 2]) b.box(x + u, y, z, 1, 1, 3, TYRE);
  b.box(x, y + 1, z, len, 1, 3, CONC3);
  b.box(x, y + 2, z, len - 3, 3, 3, cargo, cargoTint);
  b.box(x + len - 2, y + 2, z, 2, 2, 3, cab);
  b.box(x + len - 2, y + 4, z, 1, 1, 3, cab);
  b.decal('px', x + len, z, y + 3, 3, 1, WIN);
}

/** Flat roof clutter: parapet band in the realm colour plus plant boxes. */
function flatRoof(b: VoxelBuilder, x: number, y: number, z: number, w: number, d: number, tint = 0.9, col = 0xffffff): void {
  b.box(x, y, z, w, 1, d, col, tint);
  paint(b, x + 1, z + 1, w - 2, d - 2, CONC3, y + 1);
  b.box(x + 2, y + 1, z + 2, 3, 1, 2, METAL);
  if (w >= 8 && d >= 8) b.box(x + w - 4, y + 1, z + d - 4, 2, 2, 2, CONC2);
}

/** Concrete block with ribbon windows every `step` voxels and a few lit rooms. */
function slab(b: VoxelBuilder, x: number, z: number, w: number, d: number, h: number, wall: number, step = 3, y = 0): void {
  const r = block(b, x, y, z, w, h, d, wall);
  const n = Math.floor((h - 1) / step);
  ribbons(b, r, y + 1.5, n, step, 1.4, WIN);
  for (let i = 0; i < n; i++) {
    const u = 1 + ((i * 5 + x + 16) % Math.max(1, w - 3));
    onFace(b, r, 'pz', u, y + 1.5 + i * step, 2, 1.4, LIT, 0, 1);
    onFace(b, r, 'px', 1 + ((i * 3 + 4) % Math.max(1, d - 3)), y + 1.5 + i * step, 2, 1.4, i % 3 ? LIT : CONC, 0, 1);
  }
}

function suburbHouse(b: VoxelBuilder, x: number, z: number, w: number, d: number, h: number, wall: number, ridgeX: boolean, roofTint = 0.85): void {
  const r = block(b, x, 0, z, w, h, d, wall);
  panes(b, r, 1.5, h >= 7 ? 2 : 1, 3.5, WIN, { w: 2, h: 1.5, gap: 4, lit: LIT, share: 0.2 });
  door(b, r, 0x7a4a34, 2, 3, 0, 0, 1);
  gable(b, x - (ridgeX ? 0 : 1), h, z - (ridgeX ? 1 : 0), w + (ridgeX ? 0 : 2), d + (ridgeX ? 2 : 0), 0x8a5a4a, { ridgeX, tint: roofTint });
}

const house: Gen = (b, { level, variant }) => {
  const v = variant % 2;
  if (level === 0) {
    lawn(b);
    if (v === 0) {
      suburbHouse(b, -6, -5, 9, 7, 4, WHITE, true);
      b.box(1, 5, -2, 1, 4, 1, TERRA);
      paint(b, 3, -1, 5, 9, CONC2, 0.05);
      car(b, 2, 4, 0xd8483a);
      for (let x = -8; x < 2; x += 2) b.box(x, 0, 6, 1, 2, 1, WHITE);
      tree(b, -8, 2);
    } else {
      const r = block(b, -7, 0, -6, 10, 4, 8, CREAM);
      ribbon(b, r, 1.5, 1.5, WIN, 0, 1);
      flatRoof(b, -8, 4, -7, 12, 10);
      block(b, 3, 0, -4, 4, 3, 6, WHITE);
      b.decal('pz', 2, 3.5, 0, 3, 2.5, 0xffffff, 0.85);
      b.box(3, 3, -4, 4, 1, 6, CONC2);
      paint(b, -6, 3, 6, 4, CONC, 0.04); paint(b, -5, 4, 4, 2, 0x58c0e8, 0.08);
      car(b, 2, 4, 0x3a72c0);
      tree(b, -8, 4);
    }
    return;
  }
  if (level === 1) {
    if (v === 0) {
      lawn(b);
      suburbHouse(b, -7, -6, 6, 8, 7, CREAM, false);
      suburbHouse(b, 1, -6, 6, 8, 7, 0xcfe0e4, false);
      paint(b, -8, 4, 16, 4, ASPHALT, 0.05);
      for (let x = -7; x < 7; x += 4) paint(b, x, 6, 2, 0.5, LINE, 0.1);
      car(b, -6, 3, 0xeeeeee);
      tree(b, 4, 2);
    } else {
      const r = block(b, -7, 0, -6, 13, 10, 10, 0xd8c0a0);
      panes(b, r, 1.5, 3, 3, WIN, { w: 2, h: 1.5, gap: 4, lit: LIT, share: 0.25 });
      for (const y of [3, 6, 9]) { b.box(-6, y, 4, 4, 1, 1, WHITE); b.box(1, y, 4, 4, 1, 1, WHITE); }
      const s = block(b, -2, 0, -5, 3, 12, 10, CONC);
      onFace(b, s, 'pz', 1, 3, 1, 8, WIN, 0, 1);
      door(b, s, WIN, 3, 3, 0, 0, 2);
      flatRoof(b, -7, 10, -6, 5, 10); flatRoof(b, 1, 10, -6, 5, 10);
      tree(b, 5, 4); paint(b, -8, 6, 12, 2, CONC2);
    }
    return;
  }
  if (level === 2) {
    asphalt(b);
    if (v === 0) {
      // slab block with balcony ledges along the front
      slab(b, -7, -6, 14, 9, 19, CONC);
      for (let y = 4; y < 19; y += 3) b.box(-6, y - 0, 3, 12, 1, 1, y % 2 ? WHITE : CONC2);
      b.box(-1, 0, 3, 2, 20, 1, 0xffffff, 0.9);
      flatRoof(b, -7, 19, -6, 14, 9);
      mast(b, -5, 20, -4, 5);
      car(b, -7, 5, 0xe8c030); car(b, 1, 5, 0x4a8ac8);
    } else {
      const base = block(b, -7, 0, -7, 13, 4, 13, TERRA);
      ribbon(b, base, 1, 2, WIN, 0, 1);
      const r = block(b, -5, 4, -5, 9, 18, 9, CREAM);
      fins(b, r, 5, 15, WIN, 3, 0, 0, 1);
      ribbons(b, r, 8, 4, 4, 1, CREAM, 0, 0, 1);
      flatRoof(b, -5, 22, -5, 9, 9);
      block(b, -3, 23, -3, 5, 3, 5, CONC);
      mast(b, 0, 26, 0, 4);
      tree(b, 4, 4, 4);
    }
    return;
  }
  asphalt(b);
  if (v === 0) {
    // high-rise tower block
    const base = block(b, -7, 0, -6, 13, 3, 12, CONC3);
    ribbon(b, base, 0.5, 2, LIT, 0, 1);
    slab(b, -6, -5, 11, 10, 25, CONC, 3, 3);
    for (const x of [-6, -2, 1, 4]) b.box(x, 3, 5, 1, 25, 1, WHITE);
    b.box(-7, 28, -6, 13, 2, 12, 0xffffff, 0.9);
    paint(b, -6, -5, 11, 10, CONC3, 30);
    disc(b, -3, 30, -2, 2, 2, 0x9a7c5c);
    block(b, 0, 30, -3, 4, 2, 5, METAL);
    mast(b, 2, 32, -1, 2, METAL2);
    paint(b, 6.5, -6, 0.5, 12, LINE, 0.1);
  } else {
    // setback skyscraper
    slab(b, -7, -7, 13, 13, 11, 0xd6ccb4, 3);
    flatRoof(b, -7, 11, -7, 13, 13, 0, CONC2);
    slab(b, -5, -5, 10, 10, 11, 0xe2d8c0, 3, 12);
    flatRoof(b, -5, 23, -5, 10, 10, 0, CONC2);
    slab(b, -3, -3, 6, 6, 6, 0xeee4cc, 3, 24);
    b.box(-3, 30, -3, 6, 1, 6, 0xffffff, 1);
    hip(b, -2, 31, -2, 4, 4, METAL, {});
    mast(b, -1, 33, -1, 1, METAL2);
    onFace(b, { x: -5, z: -5, w: 10, d: 10 }, 'pz', 4.5, 12, 1, 11, 0xffffff, 1, 2);
    onFace(b, { x: -5, z: -5, w: 10, d: 10 }, 'px', 4.5, 12, 1, 11, 0xffffff, 1, 2);
  }
};

function tractor(b: VoxelBuilder, x: number, z: number, col: number): void {
  b.box(x, 0, z - 1, 3, 3, 1, TYRE); b.box(x, 0, z + 2, 3, 3, 1, TYRE);
  b.box(x + 4, 0, z - 1, 2, 2, 1, TYRE); b.box(x + 4, 0, z + 2, 2, 2, 1, TYRE);
  b.box(x + 1, 1, z, 5, 2, 2, col);
  b.box(x + 1, 3, z, 2, 2, 2, 0x8ac4dc);
  b.box(x + 1, 5, z, 2, 1, 2, col);
  b.box(x + 4, 3, z, 1, 3, 1, TYRE);
}

function grainBin(b: VoxelBuilder, cx: number, cz: number, r: number, h: number): void {
  disc(b, cx, 0, cz, r, h, 0xc4ccd2);
  for (let y = 1; y < h; y += 2) disc(b, cx, y, cz, r, 1, 0xa4acb4);
  cone(b, cx, h, cz, r, Math.max(2, r - 1), METAL);
}

const farm: Gen = (b, { level, variant }) => {
  const [c1, c2] = CROPS[variant % 3];
  field(b, -8, -8, 11, 11, c1, c2);
  const barn = block(b, 3, 0, -1, 5, 4, 7, METAL);
  fins(b, barn, 0, 4, METAL2, 2, 0, 0);
  door(b, barn, DARK, 3, 3, 0, 0, 2);
  gable(b, 3, 4, -1, 5, 7, CONC, { ridgeX: false, tint: 0.7 });
  if (level >= 1) { grainBin(b, 5, -5, 3, 7); }
  if (level >= 2) {
    // combine harvester with its cutting header
    b.box(-5, 0, 3, 2, 2, 1, TYRE); b.box(-5, 0, 7, 2, 2, 1, TYRE);
    b.box(-6, 1, 4, 5, 3, 3, RED);
    b.box(-3, 4, 4, 2, 2, 3, 0x8ac4dc); b.box(-3, 6, 4, 2, 1, 3, WHITE);
    b.box(0, 0, 3, 2, 2, 5, YELLOW);
    b.box(-1, 1, 5, 1, 1, 1, RED);
  } else tractor(b, -6, 5, 0x3c8c3c);
  if (level >= 3) {
    // centre-pivot irrigation arm over the crop
    for (const x of [-7, -2, 2]) { b.box(x, 0, -3, 1, 4, 1, METAL); b.box(x, 0, -4, 1, 1, 3, TYRE); }
    b.box(-7, 4, -3, 10, 1, 1, 0xdce4ea);
    for (const x of [-5, -3, 0]) b.box(x, 3, -3, 1, 1, 1, 0x9ad8f4);
  }
};

const pasture: Gen = (b, { level, variant }) => {
  for (let u = -8; u < 8; u += 3) { b.box(u, 0, -8, 1, 3, 1, METAL2); b.box(u, 0, 7, 1, 3, 1, METAL2); b.box(-8, 0, u, 1, 3, 1, METAL2); b.box(7, 0, Math.min(7, u + 1), 1, 3, 1, METAL2); }
  for (const y of [1, 2.2]) { paint(b, -8, -7.9, 16, 0.4, CONC, y); paint(b, -8, 7.5, 16, 0.4, CONC, y); paint(b, -7.9, -8, 0.4, 16, CONC, y); paint(b, 7.5, -8, 0.4, 16, CONC, y); }
  const v = variant % 3;
  const spots: [number, number][] = [[-6, -4], [-2, 0], [-6, 3]];
  if (level >= 1) spots.push([0, 3]);
  spots.forEach(([x, z], i) => {
    if (v === 0) sheep(b, x, z, 0, FLEECE[i % 3]);
    else if (v === 1) cow(b, x, z, 0, 0x22201e, 0xf4f0e8);
    else horse(b, x, z, 0, i % 2 ? 0x7a4a2a : 0xb89060);
  });
  // metal barn with a rounded roof
  const r = block(b, 0, 0, -7, 7, 3, 6, WHITE);
  door(b, r, DARK, 3, 2, 0, 0, 1);
  b.box(0, 3, -7, 7, 1, 6, METAL, 0.75); b.box(0, 4, -6, 7, 1, 4, METAL, 0.75); b.box(0, 5, -5, 7, 1, 2, METAL, 0.75);
  paint(b, -7, 6, 4, 1, 0x4a8ed0, 1); b.box(-7, 0, 6, 4, 1, 1, METAL);
  if (level >= 2) { disc(b, -4, 0, -5, 2, 9, 0x34588c); dome(b, -4, 9, -5, 2, METAL); }
  if (level >= 3) lorry(b, -1, 4, RED, METAL, 7);
};

function logs(b: VoxelBuilder, x: number, z: number, n: number, len: number, y = 0): void {
  for (let i = 0; i < n; i++) b.box(x, y, z + i * 2, len, 2, 2, i % 2 ? 0x93633a : 0x84552d);
  for (let i = 0; i < n - 1; i++) b.box(x, y + 2, z + 1 + i * 2, len, 2, 2, i % 2 ? 0x84552d : 0x93633a);
  for (let i = 0; i < n; i++) b.decal('px', x + len, z + i * 2, y, 2, 2, 0xd8ae72);
}

const lumber_camp: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xb49c70);
  const r = block(b, -8, 0, -8, 9, 5, 6, METAL);
  fins(b, r, 0, 5, METAL2, 2, 0, 0);
  door(b, r, DARK, 5, 4, 0, 0, 2);
  gable(b, -8, 5, -8, 9, 6, CONC, { ridgeX: true, tint: 0.75 });
  logs(b, -8, 0, level >= 2 ? 4 : 3, 6);
  // yellow log loader with a raised grapple
  b.box(2, 0, -6, 5, 1, 1, TYRE); b.box(2, 0, -3, 5, 1, 1, TYRE);
  b.box(2, 1, -6, 5, 2, 4, YELLOW);
  b.box(2, 3, -5, 2, 3, 3, 0x8ac4dc); b.box(2, 6, -5, 2, 1, 3, YELLOW);
  b.box(5, 3, -4, 1, 5, 1, YELLOW); b.box(5, 8, -4, 3, 1, 1, YELLOW); b.box(7, 5, -4, 1, 3, 1, TYRE);
  if (level >= 1) {
    for (let i = 0; i < 3; i++) b.box(0 + i * 3, 0, -1, 2, 2 + (i % 2), 4, 0xd8b478);
  }
  if (level >= 2) { lorry(b, -1, 4, RED, CONC3, 8); logs(b, -1, 4, 2, 5, 3); }
  if (level >= 3) { b.box(-8, 0, -1, 1, 9, 1, METAL2); b.box(-8, 9, -1, 6, 1, 1, YELLOW); }
};

function excavator(b: VoxelBuilder, x: number, z: number, y: number): void {
  b.box(x, y, z, 4, 1, 1, TYRE); b.box(x, y, z + 2, 4, 1, 1, TYRE);
  b.box(x, y + 1, z, 3, 2, 3, YELLOW);
  b.box(x + 2, y + 3, z, 1, 1, 2, 0x8ac4dc);
  b.box(x + 3, y + 3, z + 2, 1, 2, 1, YELLOW);
  b.box(x + 3, y + 5, z + 2, 3, 1, 1, YELLOW);
  b.box(x + 5, y + 2, z + 2, 1, 3, 1, YELLOW);
  b.box(x + 5, y + 1, z + 1, 2, 1, 3, TYRE);
}

const mine: Gen = (b, { level }) => {
  // open-cast terraces rising toward the back, pit floor in front
  paint(b, -8, -8, 16, 16, 0x8a7258);
  const bands = [0xb89870, 0xa4845c, 0x90704e];
  b.box(-8, 0, -8, 16, 6, 2, bands[0]); b.box(-8, 0, -6, 2, 5, 8, bands[0]);
  b.box(-6, 0, -6, 13, 4, 2, bands[1]); b.box(-6, 0, -4, 2, 3, 7, bands[1]);
  b.box(-4, 0, -4, 10, 2, 2, bands[2]); b.box(-4, 0, -2, 2, 1, 5, bands[2]);
  paint(b, -2, -2, 8, 7, 0x5c4a3c, 0.05);
  excavator(b, -1, -1, 0);
  lorry(b, -5, 4, YELLOW, 0x6c5844, 7);
  // conveyor climbing to the hopper
  const hx = 4;
  b.box(hx, 0, 3, 1, 5, 1, METAL2); b.box(hx + 3, 0, 3, 1, 5, 1, METAL2);
  b.box(hx, 0, 6, 1, 5, 1, METAL2); b.box(hx + 3, 0, 6, 1, 5, 1, METAL2);
  b.box(hx, 5, 3, 4, 3 + level, 4, METAL);
  b.box(hx, 6, 3, 4, 1, 4, 0xffffff, 0.8);
  for (let i = 0; i < 5; i++) b.box(5, 1 + i, -2 + i, 2, 1, 2, 0x3c3c42);
  if (level >= 1) steppedPyramid(b, -5, 6, -7, 4, 3, 2, 1, 1, 0x5c4a3c);
  if (level >= 2) { b.box(-8, 6, -7, 3, 4, 3, CONC); flatRoof(b, -8, 10, -7, 3, 3); }
  if (level >= 3) { lattice(b, 1, 6, -6, 2, 10, RED); hoop(b, 1, 18, -6, 2, 1, METAL); }
};

function gantry(b: VoxelBuilder, x: number, z: number, h: number, col: number): void {
  b.box(x, 0, z, 1, h, 1, col); b.box(x + 5, 0, z, 1, h, 1, col);
  b.box(x, 0, z + 3, 1, h, 1, col); b.box(x + 5, 0, z + 3, 1, h, 1, col);
  b.box(x, h - 3, z, 6, 1, 1, col); b.box(x, h - 3, z + 3, 6, 1, 1, col);
  b.box(x - 1, h, z + 1, 11, 1, 2, col);
  b.box(x + 1, h + 1, z + 1, 2, 2, 2, WHITE);
  b.box(x + 8, h - 4, z + 1, 1, 4, 1, TYRE);
}

const dock: Gen = (b, { level }) => {
  waterPatch(b, 1, -8, 7, 16);
  b.box(-8, 0, -8, 9, 2, 16, CONC2);
  paint(b, 0, -8, 0.5, 16, LINE, 2.05);
  // small tug
  b.box(3, 0, -2, 4, 2, 8, RED); b.box(4, 0, 6, 2, 2, 1, RED);
  b.box(3, 2, -1, 4, 1, 6, CONC3);
  b.box(4, 3, 0, 2, 2, 3, WHITE); b.box(4, 5, 0, 2, 1, 2, 0xffffff, 1);
  const colors = [RED, 0x2e6cb4, 0x3c8c54, 0xd88028];
  b.oy = 2;
  const sheds = level >= 1;
  if (sheds) {
    const r = block(b, -8, 0, -8, 6, 5, 7, METAL);
    fins(b, r, 0, 5, METAL2, 2, 0, 0);
    gable(b, -8, 5, -8, 6, 7, CONC, { ridgeX: false, tint: 0.75 });
  }
  const n = 2 + level * 2;
  const spots: [number, number, number][] = [[-8, 1, 0], [-8, 4, 0], [-8, 1, 2], [-8, 6, 0], [-8, 4, 2], [-5, -8, 0], [-8, -4, 0], [-8, 4, 4]];
  for (let i = 0; i < n; i++) {
    const [x, z, y] = spots[i];
    if (sheds && z < -1) continue;
    container(b, x, y, z, colors[i % 4], 5, 2, i === 0 ? 1 : 0);
  }
  b.oy = 0;
  gantry(b, -5, -3, level >= 3 ? 14 : 10, YELLOW);
  if (level >= 2) mast(b, -7, 2, -1, 8, METAL2, LIT);
};

const market: Gen = (b, { level }) => {
  asphalt(b);
  for (let x = -6; x < 8; x += 4) paint(b, x, 3, 0.5, 5, WHITE, 0.05);
  const w = [8, 12, 14, 16][level], d = [6, 7, 8, 8][level];
  const x = -w / 2, z = -8;
  const r = block(b, x, 0, z, w, 4 + (level >= 3 ? 1 : 0), d, CREAM);
  const h = 4 + (level >= 3 ? 1 : 0);
  onFace(b, r, 'pz', 1, 0, w - 2, 2.5, 0x6cb8dc, 0, 1);
  onFace(b, r, 'px', 1, 0, d - 2, 2.5, 0x6cb8dc, 0, 1);
  onFace(b, r, 'pz', w / 2 - 1, 0, 2, 2.5, DARK, 0, 2);
  b.box(x, 3, z + d, w, 1, 1, 0xffffff, 1);
  flatRoof(b, x, h, z, w, d);
  if (level >= 2) {
    // roadside sign pylon
    b.box(5, 0, 5, 1, 9, 1, METAL2);
    b.box(3, 9, 5, 5, 4, 1, 0xffffff, 1);
    onFace(b, { x: 3, z: 5, w: 5, d: 1 }, 'pz', 1, 10, 3, 2, 0xfff2b0);
  }
  if (level >= 3) {
    const u = block(b, -5, 6, -7, 10, 4, 6, WHITE);
    ribbon(b, u, 7, 2, 0x6cb8dc, 0, 1);
    b.box(-5, 10, -7, 10, 1, 6, 0xffffff, 0.9);
    dome(b, 0, 11, -4, 3, 0x9cd4e8);
  }
  car(b, -7, 1, 0xd8483a);
  if (level >= 1) car(b, -1, 1, 0x3a72c0);
  if (level >= 2) car(b, -6, 5, 0xeeeeee);
  if (level === 0) { b.box(4, 0, 3, 2, 3, 1, RED); b.box(4, 3, 3, 2, 1, 1, WHITE); }
};

/** Red-and-white banded chimney. */
function striped(b: VoxelBuilder, x: number, z: number, h: number, puffs = 2): void {
  for (let y = 0; y < h; y += 3) b.box(x, y, z, 2, Math.min(3, h - y), 2, (y / 3) % 2 ? RED : WHITE);
  paint(b, x, z, 2, 2, DARK, h);
  if (puffs) smoke(b, x, h, z, puffs, 0xdcdcdc);
}

const workshop: Gen = (b, { level }) => {
  asphalt(b);
  const w = level >= 1 ? 11 : 9;
  const r = block(b, -8, 0, -3, w, 5, 9, METAL);
  fins(b, r, 0, 5, METAL2, 2, 0, 0);
  ribbon(b, r, 3.2, 1, LIT, 0, 1, 1);
  for (let i = 0; i < 3; i++) gable(b, -8, 5, -3 + i * 3, w, 3, CONC, { ridgeX: true, tint: 0.7 });
  striped(b, 4, -7, 16 + level * 3);
  const off = block(b, -8, 0, -8, 7, 7, 5, CONC);
  ribbons(b, off, 1.5, 2, 3, 1.4, WIN, 1);
  flatRoof(b, -8, 7, -8, 7, 5);
  lorry(b, -1, 5, 0x2e6cb4, 0xffffff, 8, 0, 1);
  if (level >= 2) striped(b, 1, -7, 14 + level * 2, 1);
  if (level >= 3) {
    // hyperboloid cooling tower
    profile(b, 5, 0, 0, [3, 3, 3, 2, 2, 2, 3], 2, (i) => (i % 2 ? CONC : CONC2));
    disc(b, 5, 14, 0, 2, 1, DARK);
    smoke(b, 4, 15, -1, 2, 0xf0f0f0);
  } else {
    disc(b, 5, 0, 1, 2, 4, 0xd8dcd4); dome(b, 5, 4, 1, 2, 0xd8dcd4);
  }
};

const granary: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xb4a482);
  const h = 10 + level * 3;
  const n = Math.min(3, level + 1);
  for (let i = 0; i < n; i++) {
    disc(b, -5 + i * 5, 0, -4, 3, h, i % 2 ? CONC2 : CONC);
    disc(b, -5 + i * 5, h, -4, 2, 1, CONC3);
    disc(b, -5 + i * 5, h - 3, -4, 3, 1, 0xffffff, 0.8);
  }
  const hh = h + 6;
  const head = block(b, -8, 0, -1, 4, hh, 4, CREAM);
  panes(b, head, hh - 4, 1, 3, WIN, { gap: 2 });
  b.box(-8, hh, -1, 4, 1, 4, METAL);
  if (n > 1) { b.box(-6, h + 1, -4, 11, 1, 1, METAL2); b.box(-6, h + 1, -3, 1, 1, 3, METAL2); }
  grainBin(b, 3, 3, 2 + (level >= 2 ? 1 : 0), 5 + level);
  lorry(b, -7, 5, 0x3c8c54, TAN, 7);
};

const shrine: Gen = (b, { level }) => {
  b.box(-7, 0, -7, 14, 1, 14, CONC);
  b.oy = 1;
  // white A-frame chapel with a glass gable end
  const rows = 7 + level;
  for (let i = 0; i < rows; i++) {
    const half = Math.max(1, Math.ceil((5 * (rows - i)) / rows));
    b.box(-half, i, -5, 1, 1, 8, 0xffffff, 0.95);
    b.box(half - 1, i, -5, 1, 1, 8, 0xffffff, 0.95);
    if (half > 1) b.box(-half + 1, i, -4, 2 * half - 2, 1, 6, WHITE);
    if (half > 1) b.decal('pz', 2, -half + 1, i, 2 * half - 2, 1, i % 3 === 2 ? 0xfff0b0 : 0x7cc4e4);
  }
  b.box(-1, rows, -5, 2, 1, 8, GOLD);
  b.box(-6, 0, 4, 1, 9 + level * 2, 1, WHITE);
  hoop(b, -5, 10 + level * 2, 4, 2, 1, GOLD);
  b.oy = 0;
  tree(b, 4, 4, 1);
  if (level >= 2) flag(b, 6, 1, -7, 9, 0xffffff, 1, 6, CONC3);
  if (level >= 3) flag(b, -7, 1, -7, 9, 0xffffff, 3, 5, CONC3);
};

/** Modernist sanctuary: a stair of tinted concrete sails rising toward the back, with a twin-blade pylon. */
function sanctuary(b: VoxelBuilder, level: number): void {
  const n = 4;
  for (let i = 0; i < n; i++) {
    const z = 3 - (i + 1) * 3 + 1;
    const h = 4 + i * (2 + Math.min(level, 2));
    const half = 4 + (level >= 2 ? 1 : 0) - (i === 3 ? 1 : 0);
    const r = block(b, -half, 0, z, half * 2, h, 3, WHITE);
    onFace(b, r, 'pz', 1, i === 0 ? 0 : h - 3, half * 2 - 2, i === 0 ? 3 : 2, i === 0 ? DARK : 0x7cc4e4);
    if (i > 0) onFace(b, r, 'px', 1, 1, 1, h - 2, 0xf4d878);
    b.box(-half - 1, h, z, half * 2 + 2, 1, 3, 0xffffff, 0.95);
    b.box(-half + 1, h + 1, z, half * 2 - 2, 1, 1, 0xffffff, 0.75);
  }
  const ph = 15 + level * 5;
  b.box(5, 0, 3, 1, ph, 2, CONC); b.box(7, 0, 3, 1, ph - 3, 2, CONC2);
  for (let y = ph - 7; y < ph - 3; y += 2) b.box(6, y, 3, 1, 1, 2, GOLD);
  b.box(5, ph, 3, 1, 2, 1, GOLD);
  if (level >= 3) {
    for (const x of [-8, 6]) {
      const r = block(b, x, 0, -7, 2, 6, 9, CONC);
      fins(b, r, 1, 4, 0x7cc4e4, 2, 0, 0);
    }
  }
}

const temple: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, CONC2);
  sanctuary(b, level);
  paint(b, -3, 5, 6, 3, 0x58b0dc, 0.05);
};

function pillars(b: VoxelBuilder, x: number, z: number, w: number, h: number): void {
  for (let u = 0; u < w; u += 2) b.box(x + u, 0, z, 1, h, 1, WHITE);
  b.box(x - 1, h, z - 1, w + 1, 1, 2, WHITE);
}

const palace: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, CONC);
  paint(b, -4, 4, 8, 4, LAWN, 0.04);
  if (level === 0) {
    slab(b, -6, -6, 12, 8, 8, WHITE, 3);
    pillars(b, -4, 3, 9, 7);
    b.box(-6, 8, -6, 12, 1, 9, 0xffffff, 0.9);
    flag(b, 0, 9, -2, 9, 0xffffff, 4, 3, METAL2);
    return;
  }
  slab(b, -5, -4, 10, 6, 9, WHITE, 3);
  pillars(b, -4, 3, 9, 8);
  gable(b, -5, 9, 2, 10, 2, WHITE, { ridgeX: false, inset: 2, tint: 0.7 });
  if (level >= 2) {
    for (const x of [-8, 5]) { slab(b, x, -7, 3, 11, 7, CREAM, 3); b.box(x, 7, -7, 3, 1, 11, 0xffffff, 0.9); }
  } else { slab(b, -8, -3, 3, 5, 6, CREAM, 3); slab(b, 5, -3, 3, 5, 6, CREAM, 3); }
  if (level === 1) {
    slab(b, -3, -7, 6, 3, 15, CREAM, 3);
    b.box(-3, 15, -7, 6, 1, 3, 0xffffff, 1);
    flag(b, 0, 16, -6, 8, 0xffffff, 4, 3, METAL2);
  } else if (level === 2) {
    slab(b, -4, -8, 8, 5, 22, CONC, 3);
    b.box(-4, 22, -8, 8, 2, 5, 0xffffff, 0.9);
    mast(b, 0, 24, -6, 6);
    flag(b, -7, 8, 2, 8, 0xffffff, 3, 2, METAL2);
  } else {
    // capitol: drum, colonnade ring and a great white dome
    b.box(-5, 9, -6, 10, 2, 9, CONC);
    disc(b, 0, 11, -2, 4, 6, WHITE);
    for (let i = -2; i <= 2; i += 2) { b.decal('pz', 2, i - 0.5, 12, 1, 4, WIN); b.decal('px', 4, -2 + i - 0.5, 12, 1, 4, WIN); }
    disc(b, 0, 17, -2, 5, 1, 0xffffff, 1);
    const top = dome(b, 0, 18, -2, 5, WHITE);
    disc(b, 0, top, -2, 2, 3, CREAM);
    dome(b, 0, top + 3, -2, 2, GOLD);
    b.box(0, top + 5, -2, 1, 3, 1, GOLD);
    flag(b, -7, 8, 3, 9, 0xffffff, 3, 2, METAL2);
    flag(b, 4, 8, -6, 9, 0xffffff, 3, 2, METAL2);
  }
};

function sandbags(b: VoxelBuilder, x: number, z: number, w: number, d: number): void {
  b.box(x, 0, z, w, 1, d, TAN);
  for (let u = 0; u < Math.max(w, d); u += 3) {
    if (w > d) b.box(x + u, 1, z, Math.min(2, w - u), 1, d, 0xb09868);
    else b.box(x, 1, z + u, w, 1, Math.min(2, d - u), 0xb09868);
  }
}

function dish(b: VoxelBuilder, cx: number, y: number, cz: number): void {
  b.box(cx, y, cz, 1, 3, 1, METAL2);
  b.box(cx - 2, y + 3, cz, 5, 1, 2, WHITE);
  b.box(cx - 3, y + 4, cz - 1, 7, 2, 1, WHITE);
  b.box(cx - 2, y + 6, cz - 1, 5, 1, 1, WHITE);
  b.box(cx, y + 5, cz + 1, 1, 1, 1, RED);
}

const fort: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xa89878);
  sandbags(b, -7, 6, 5, 2); sandbags(b, 2, 6, 5, 2); sandbags(b, 6, -7, 2, 13); sandbags(b, -8, -7, 2, 13); sandbags(b, -7, -8, 14, 2);
  const h = 3 + Math.min(level, 2);
  const core = block(b, -4, 0, -4, 9, h, 8, CONC2);
  ribbon(b, core, h - 1.5, 0.8, DARK, 0, 1);
  b.box(-3, h, -3, 7, 1, 6, CONC3);
  // gun turret
  disc(b, 0, h + 1, 0, 3, 2, OLIVE);
  b.box(2, h + 2, 0, 6, 1, 1, OLIVE2);
  b.box(-1, h + 3, -1, 2, 1, 2, OLIVE2);
  flag(b, -4, h + 1, -4, 9, 0xffffff, 4, 3, METAL2);
  if (level >= 1) {
    lattice(b, -5, 0, 4, 2, 9, METAL2);
    block(b, -7, 9, 2, 4, 3, 4, OLIVE);
    paint(b, -7, 2, 4, 4, 0x3c4224, 12);
    b.box(-7, 12, 2, 4, 1, 4, 0xffffff, 0.8);
  }
  if (level >= 2) dish(b, 4, h + 1, -3);
  if (level >= 3) {
    // missile launcher
    b.box(3, 0, 2, 4, 2, 4, OLIVE2);
    for (const z of [2, 4]) { for (let i = 0; i < 4; i++) b.box(3 + i, 2 + i, z, 2, 1, 1, WHITE); b.box(7, 6, z, 1, 1, 1, RED); }
  }
};

function quonset(b: VoxelBuilder, x: number, z: number, w: number, d: number): void {
  b.box(x, 0, z, w, 2, d, OLIVE);
  b.box(x + 1, 2, z, w - 2, 1, d, OLIVE);
  b.box(x + 2, 3, z, w - 4, 1, d, OLIVE2);
  b.decal('pz', z + d, x + 2, 0, w - 4, 2, DARK);
  for (let u = z + 2; u < z + d - 1; u += 3) b.decal('py', 4, x + 2, u, w - 4, 1, 0xffffff, 0.7);
}

const barracks: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xa49878);
  quonset(b, -8, -8, 6, 10);
  quonset(b, -1, -8, 6, 10);
  flag(b, 6, 0, -7, 13, 0xffffff, 1, 5, METAL2);
  b.box(6, 8, -7, 2, 5, 1, 0xffffff, 1);
  lorry(b, -7, 4, OLIVE2, OLIVE, 7);
  for (let i = 0; i < 2 + Math.min(level, 1); i++) person(b, 2 + i * 2 - 1, 5 - i * 2, { body: OLIVE, hat: OLIVE2, head: SKIN, legs: 1 });
  if (level >= 2) {
    lattice(b, 6, 0, -2, 2, 9, METAL2);
    b.box(4, 9, -4, 4, 3, 4, OLIVE);
    b.box(4, 12, -4, 4, 1, 4, 0xffffff, 0.8);
  }
  if (level >= 1) sandbags(b, -8, 2, 8, 1);
  if (level >= 3) {
    // helicopter on its pad
    paint(b, 0, 1, 8, 7, ASPHALT, 0.05); paint(b, 2, 3, 4, 0.8, LINE, 0.1); paint(b, 2, 5, 4, 0.8, LINE, 0.1); paint(b, 3.6, 3, 0.8, 2.8, LINE, 0.1);
    b.box(2, 0, 3, 4, 1, 1, TYRE); b.box(2, 0, 6, 4, 1, 1, TYRE);
    b.box(1, 1, 3, 6, 3, 4, OLIVE2); b.box(6, 2, 3, 2, 2, 4, 0x8ac4dc);
    b.box(-4, 2, 4, 5, 1, 1, OLIVE2); b.box(-5, 2, 4, 1, 3, 1, OLIVE2);
    b.box(3, 4, 4, 1, 1, 1, METAL2); b.box(-2, 5, 4, 10, 1, 1, TYRE); b.box(3, 5, 1, 1, 1, 7, TYRE);
  }
};

const library: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, CONC);
  // stacked cantilevered concrete decks on pilotis with glass between
  for (const x of [-5, 4]) for (const z of [-5, 3]) b.box(x, 0, z, 1, 3, 1, CONC3);
  const core = block(b, -3, 0, -4, 6, 3, 6, 0x7cc4e4);
  fins(b, core, 0, 3, CONC3, 2, 0, 0);
  const floors: [number, number, number, number][] = [[-6, -6, 12, 11], [-7, -4, 13, 11], [-5, -7, 12, 11], [-6, -5, 11, 10]];
  let y = 3;
  for (let i = 0; i <= Math.min(2, level); i++) {
    const [x, z, w, d] = floors[i];
    b.box(x, y, z, w, 1, d, WHITE);
    const g = block(b, x + 1, y + 1, z + 1, w - 2, 3, d - 2, 0x6cacd0);
    fins(b, g, y + 1, 3, WHITE, 2.5, 0, 0, 0.6);
    onFace(b, g, 'pz', 1, y + 2, 3, 1.5, LIT, 0, 1);
    y += 4;
  }
  const top = floors[Math.min(3, level)];
  b.box(top[0], y, top[1], top[2], 1, top[3], WHITE);
  b.box(top[0], y + 1, top[1], top[2], 1, 1, 0xffffff, 1);
  b.box(top[0], y + 1, top[1], 1, 1, top[3], 0xffffff, 1);
  if (level >= 3) { dome(b, 1, y + 1, 0, 4, 0x9cd4e8); b.box(1, y + 5, 0, 1, 3, 1, GOLD); }
  tree(b, 5, 5);
};

const monument: Gen = (b, { variant }) => {
  switch (variant % 6) {
    case 0: { // the first rocket beside its launch gantry
      b.box(-7, 0, -7, 14, 2, 14, CONC2);
      paint(b, -7, 5, 14, 1, LINE, 2.05);
      for (const [x, z] of [[-1, 4], [4, -1], [-1, -4], [-4, -1]]) { b.box(x, 2, z, 2, 4, 1, 0xffffff, 1); }
      disc(b, 0, 4, 0, 3, 18, WHITE);
      disc(b, 0, 11, 0, 3, 2, DARK); disc(b, 0, 18, 0, 3, 1, 0xffffff, 1);
      disc(b, 0, 22, 0, 2, 5, WHITE);
      cone(b, 0, 27, 0, 2, 3, RED);
      b.box(0, 30, 0, 1, 3, 1, METAL2);
      lattice(b, -5, 2, -4, 2, 25, RED, RED, false);
      b.box(-4, 21, -4, 4, 1, 2, METAL2);
      break;
    }
    case 1: { // abstract sculpture
      b.box(-7, 0, -7, 14, 1, 14, CONC);
      b.box(-4, 1, -4, 8, 1, 8, CONC3);
      b.box(-3, 2, -3, 6, 6, 6, 0xffffff, 1);
      b.box(-1, 8, -4, 5, 5, 5, WHITE);
      b.box(-4, 13, -1, 5, 4, 5, 0xffffff, 0.85);
      b.box(0, 17, -2, 4, 4, 4, GOLD);
      b.box(-2, 21, 0, 3, 3, 3, RED);
      for (const [x, z] of [[-7, 5], [5, 5], [5, -7]]) tree(b, x, z, 1);
      break;
    }
    case 2: { // stadium
      paint(b, -8, -8, 16, 16, CONC2);
      ring(b, 0, 0, 0, 7, 3, CONC, 0, 2);
      ring(b, 0, 3, 0, 8, 3, WHITE, 0, 1);
      ring(b, 0, 6, 0, 8, 1, 0xffffff, 1, 1);
      ring(b, 0, 3, 0, 6, 1, 0xffffff, 0.8, 1);
      paint(b, -4, -4, 8, 8, 0x4ca848, 0.1); paint(b, -0.25, -4, 0.5, 8, WHITE, 0.15);
      for (const [x, z] of [[-8, -8], [7, -8], [-8, 7], [7, 7]]) { b.box(x, 0, z, 1, 13, 1, METAL2); b.box(x - (x > 0 ? 1 : 0), 13, z, 2, 2, 1, 0xfff4c0); }
      break;
    }
    case 3: { // colossus holding a torch
      steppedPyramid(b, 0, 0, 0, 14, 14, 2, 2, 1, CONC2);
      const p = block(b, -4, 4, -4, 8, 8, 8, CONC);
      fins(b, p, 6, 4, CONC3, 2, 0, 0);
      const TEAL = 0x6cb4a0, TEAL2 = 0x549484;
      b.box(-3, 12, -3, 6, 4, 6, TEAL2);
      b.box(-2, 16, -2, 5, 6, 4, TEAL);
      b.box(-1, 22, -1, 3, 3, 3, TEAL);
      for (const [x, z] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) b.box(x, 25, z, 1, 2, 1, TEAL2);
      b.box(3, 20, 0, 2, 6, 2, TEAL);
      b.box(3, 26, 0, 3, 1, 3, GOLD);
      b.box(3, 27, 0, 2, 3, 2, 0xf8a028); b.box(3, 30, 0, 1, 2, 1, 0xfff0a0);
      b.box(-4, 17, 1, 2, 4, 2, TEAL2);
      onFace(b, p, 'pz', 2, 6, 4, 3, 0xffffff, 1, 1);
      break;
    }
    case 4: { // great hollow-cube arch
      b.box(-8, 0, -6, 16, 1, 12, CONC2);
      for (let i = 0; i < 4; i++) b.box(-6 + i, i === 0 ? 0 : 1, 4 + (3 - i), 12 - 2 * i, 1, 1, CONC);
      b.box(-7, 1, -4, 3, 15, 8, WHITE); b.box(4, 1, -4, 3, 15, 8, WHITE);
      b.box(-7, 16, -4, 14, 3, 8, WHITE);
      b.box(-4, 1, -4, 8, 2, 8, CONC);
      for (let y = 3; y < 15; y += 3) { b.decal('pz', 4, -6, y, 1, 1.5, WIN); b.decal('pz', 4, 5, y, 1, 1.5, WIN); b.decal('px', 7, -2, y, 4, 1.5, WIN); }
      b.decal('pz', 4, -6, 17, 12, 1, 0xffffff, 1);
      b.box(-2, 11, -1, 4, 4, 1, GOLD);
      break;
    }
    default: { // twin blades around an eternal flame
      steppedPyramid(b, 0, 0, 0, 14, 14, 2, 1, 2, CONC2, CONC);
      for (let i = 0; i < 6; i++) { b.box(-4 + Math.floor(i / 2), 2 + i * 4, -2, 2, 4, 4 - Math.floor(i / 3), CONC); b.box(2 - Math.floor(i / 2), 2 + i * 4, -2, 2, 4, 4 - Math.floor(i / 3), CONC2); }
      b.box(-1, 26, -1, 2, 3, 2, GOLD);
      b.box(-2, 2, 2, 4, 1, 4, DARK);
      b.box(-1, 3, 3, 2, 2, 2, 0xf08a28); b.box(0, 5, 3, 1, 2, 1, 0xfff0a0);
      flag(b, -7, 2, 3, 9, 0xffffff, 1, 6, METAL2);
      flag(b, 5, 2, 3, 9, 0xffffff, 1, 6, METAL2);
      break;
    }
  }
};

const tomb: Gen = (b, { variant }) => {
  switch (variant % 3) {
    case 0: { // black memorial wall and flame
      paint(b, -8, -8, 16, 16, CONC);
      const w = block(b, -8, 0, -6, 16, 6, 2, 0x26262c);
      for (let y = 1; y < 5; y++) onFace(b, w, 'pz', 1 + (y % 2), y, 13, 0.4, 0x8a8c94);
      b.box(-8, 6, -6, 16, 1, 2, CONC3);
      b.box(-2, 0, 0, 4, 1, 4, CONC3); b.box(-1, 1, 1, 2, 2, 2, 0xf08a28); b.box(0, 3, 1, 1, 2, 1, 0xfff0a0);
      flag(b, 6, 0, 3, 10, 0xffffff, 1, 6, METAL2);
      for (const x of [-6, -4, 3]) { b.box(x, 0, -3, 1, 1, 1, LEAF); b.box(x, 1, -3, 1, 1, 1, RED); }
      break;
    }
    case 1: { // war cemetery
      lawn(b);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) b.box(-7 + i * 4, 0, -6 + j * 4, 2, 2, 1, WHITE);
      flag(b, -7, 0, 5, 11, 0xffffff, 4, 3, METAL2);
      for (const x of [-2, 2, 5]) tree(b, x, 5, 0, 0x3c6c3c);
      break;
    }
    default: { // modernist mausoleum
      b.box(-7, 0, -7, 14, 1, 14, CONC2);
      const r = block(b, -4, 1, -5, 8, 6, 8, WHITE);
      door(b, r, DARK, 2, 4, 1, 0, 1);
      fins(b, r, 2, 4, CONC3, 2, 0, 0);
      b.box(-6, 7, -7, 12, 2, 12, CONC);
      b.box(-6, 9, -7, 12, 1, 12, 0xffffff, 0.8);
      for (const [x, z] of [[-6, 4], [5, 4], [-6, -7], [5, -7]]) b.box(x, 1, z, 1, 6, 1, CONC);
      paint(b, -4, 4, 8, 3, 0x58b0dc, 1.05);
      break;
    }
  }
};

const tower: Gen = (b, { level }) => {
  if (level === 0) { // water tower
    for (const [x, z] of [[-4, -4], [3, -4], [-4, 3], [3, 3]]) b.box(x, 0, z, 1, 11, 1, METAL2);
    b.box(-1, 0, -1, 2, 11, 2, METAL);
    disc(b, 0, 10, 0, 4, 1, METAL);
    profile(b, 0, 11, 0, [4, 5, 6, 6, 5, 3], 1, WHITE, (i) => (i === 2 || i === 3 ? 1 : 0));
    mast(b, 0, 17, 0, 2, METAL2);
  } else if (level === 1) { // control tower
    const base = block(b, -7, 0, -7, 9, 4, 7, CONC);
    ribbon(b, base, 1, 1.5, WIN, 0, 1);
    flatRoof(b, -7, 4, -7, 9, 7);
    disc(b, 1, 0, 1, 2, 16, WHITE);
    disc(b, 1, 16, 1, 3, 1, CONC3);
    disc(b, 1, 17, 1, 5, 3, 0x5cc0d8);
    disc(b, 1, 20, 1, 5, 1, 0xffffff, 0.9);
    disc(b, 1, 21, 1, 3, 1, CONC);
    mast(b, 1, 22, 1, 5);
  } else if (level === 2) { // radio mast
    const hut = block(b, -8, 0, -8, 6, 4, 5, CONC);
    ribbon(b, hut, 1, 1.5, WIN, 0, 1);
    flatRoof(b, -8, 4, -8, 6, 5);
    lattice(b, 1, 0, 1, 5, 12, RED);
    lattice(b, 1, 12, 1, 2, 10, WHITE, WHITE, false);
    lattice(b, 1, 22, 1, 2, 8, RED, RED, false);
    mast(b, 1, 30, 1, 3);
    dish(b, 1, 19, 3);
    b.box(-2, 12, -2, 6, 1, 6, 0xffffff, 0.9);
  } else { // television needle
    ring(b, 0, 0, 0, 7, 2, CONC2, 0, 2);
    disc(b, 0, 0, 0, 4, 4, CONC);
    disc(b, 0, 4, 0, 3, 6, WHITE);
    disc(b, 0, 10, 0, 2, 12, WHITE);
    disc(b, 0, 22, 0, 4, 1, CONC3);
    disc(b, 0, 23, 0, 6, 2, 0x5cc0d8);
    disc(b, 0, 25, 0, 6, 1, 0xffffff, 1);
    disc(b, 0, 26, 0, 4, 1, WHITE);
    for (let y = 27; y < 34; y += 2) b.box(0, y, 0, 1, 2, 1, (y - 27) % 4 ? WHITE : RED);
    b.box(0, 35, 0, 1, 1, 1, RED);
  }
};

const holy_site: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, CONC);
  if (level === 0) {
    ring(b, 0, 0, 0, 6, 1, CONC3, 0, 1);
    for (const [x, z, h] of [[-6, -2, 9], [4, -2, 9], [-2, -6, 12], [-2, 4, 6]]) { b.box(x, 0, z, 2, h, 2, WHITE); b.box(x, h, z, 2, 1, 2, 0xffffff, 1); }
    steppedPyramid(b, 0, 0, 0, 6, 6, 2, 1, 1, CONC2);
    b.box(-1, 2, -1, 2, 3, 2, GOLD);
    b.box(-1, 5, -1, 2, 2, 2, 0xfff0a0);
    return;
  }
  b.box(-8, 0, -8, 16, 1, 16, CONC);
  b.oy = 1;
  sanctuary(b, Math.min(3, level));
  paint(b, -5, 5, 9, 3, 0x58b0dc, 0.05);
  b.oy = 0;
  flag(b, -8, 1, 5, 9, 0xffffff, 1, 6, METAL2);
  if (level >= 2) flag(b, -8, 1, -8, 12, 0xffffff, 3, 4, METAL2);
  if (level >= 3) flag(b, 4, 1, -8, 12, 0xffffff, 3, 4, METAL2);
};

const ruin: Gen = (b, { variant }) => {
  paint(b, -7, -7, 14, 14, 0x5a564e);
  const rubble = (x: number, z: number, y = 0): void => { b.box(x, y, z, 1 + ((x + z) & 1), 1, 1 + ((x * z) & 1), CONC2); };
  const rebar = (x: number, y: number, z: number, h: number): void => { b.box(x, y, z, 1, h, 1, 0x7a4a34); };
  switch (variant % 3) {
    case 0: { // pancaked floors
      for (const [x, y, z] of [[-6, 0, -6], [-6, 3, -6], [-6, 6, -6]]) b.box(x, y + 2, z, y === 6 ? 5 : 9 - y / 3, 1, y === 6 ? 4 : 7, CONC);
      for (const [x, z, h] of [[-6, -6, 9], [-1, -6, 6], [-6, 0, 5], [2, -6, 3]]) b.box(x, 0, z, 1, h, 1, CONC3);
      b.box(-1, 0, 1, 7, 1, 5, CONC); b.box(1, 1, 2, 5, 1, 3, CONC2); b.box(3, 2, 3, 2, 1, 2, CONC);
      rebar(-6, 9, -6, 2); rebar(-1, 6, -6, 2); rebar(5, 1, 5, 3);
      rubble(-5, 4); rubble(4, -3); rubble(6, 1); rubble(-2, 6);
      break;
    }
    case 1: { // skeleton frame
      for (const x of [-6, -1, 4]) for (const z of [-5, 1]) b.box(x, 0, z, 1, x === 4 ? 6 : 11 - (z > 0 ? 3 : 0), 1, CONC3);
      b.box(-6, 5, -5, 11, 1, 1, CONC3); b.box(-6, 10, -5, 6, 1, 1, CONC3); b.box(-6, 5, 1, 6, 1, 1, CONC3); b.box(-6, 5, -4, 1, 1, 5, CONC3);
      b.box(-5, 5, -4, 4, 1, 3, CONC);
      rebar(-1, 11, -5, 2); rebar(4, 6, -5, 3);
      rubble(1, 3); rubble(-4, 4); rubble(5, 5); rubble(2, -2); rubble(-6, 6);
      paint(b, -3, -2, 7, 6, 0x2a2622, 0.05);
      break;
    }
    default: { // bombed street with a wreck
      const a = block(b, -7, 0, -7, 6, 6, 2, 0xb8a488);
      panes(b, a, 1.5, 2, 3, DARK, { w: 2, h: 1.5, gap: 3 });
      b.box(-7, 6, -7, 2, 3, 2, 0xb8a488);
      b.box(4, 0, -6, 2, 4, 5, CONC2); b.box(4, 4, -6, 2, 2, 2, CONC2);
      car(b, -3, 3, 0x6a4030, 0, 0, DARK);
      rubble(-5, 0); rubble(0, -3); rubble(3, 2); rubble(5, 5); rubble(-6, 5); rubble(1, 0, 0);
      steppedPyramid(b, 0, 0, -4, 4, 4, 2, 1, 1, CONC2, CONC);
      break;
    }
  }
};

const banner: Gen = (b, { variant }) => {
  b.box(-2, 0, -2, 4, 2, 4, CONC);
  paint(b, -2, -2, 4, 4, LEAF2, 2.05);
  b.box(0, 2, 0, 1, 18, 1, 0xd8dce0);
  b.box(0, 20, 0, 1, 1, 1, GOLD);
  if (variant % 2 === 0) {
    b.box(1, 13, 0, 6, 6, 1, 0xffffff, 1);
    b.decal('pz', 1, 1, 15, 6, 2, 0xf4f0e8); b.decal('nz', 0, 1, 15, 6, 2, 0xf4f0e8);
  } else {
    b.box(1, 13, 0, 6, 6, 1, 0xffffff, 1);
    b.decal('pz', 1, 3, 15, 2, 2, GOLD); b.decal('nz', 0, 3, 15, 2, 2, GOLD);
  }
  b.box(-2, 2, 1, 1, 2, 1, METAL2); b.box(-2, 4, 1, 1, 1, 1, 0xfff4c0);
};

export const MODERN: EraSet = {
  house, farm, pasture, lumber_camp, mine, dock, market, workshop, granary, shrine, temple, palace,
  fort, barracks, library, monument, tomb, tower, holy_site, ruin, banner,
};

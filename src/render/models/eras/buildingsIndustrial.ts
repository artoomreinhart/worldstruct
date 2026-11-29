// Tech age 1, Industrial: red brick, slate, smokestacks, wrought iron and glass, gas lamps, steam.
// Roofs are slate washed with the realm colour; awnings, doors and flags take the pure tint.
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { cone, disc, dome, fenceRect, flag, gable, hip, person, steppedPyramid } from '../shapes';
import { barrel, cow, crate, haystack, horse, sack, sheep } from '../animals';
import {
  CROPS, DARK, FLEECE, GOLD, SKIN, block, door, field, fins, hoop, lattice, onFace, paint, panes, ribbon,
  ribbons, smoke, stack, tree, waterPatch, type EraSet, type Rect,
} from './buildingsKit';

const BRICK = 0xa6503a, BRICK2 = 0x8c4232, BRICK3 = 0xb4684a, SOOT = 0x3c3634, SLATE = 0x4a505c, STONE = 0xc2b49a;
const STONE2 = 0x9c907a, IRON = 0x3a4046, GLASS = 0x9ccacc, WIN = 0x2c3640, LIT = 0xf8cc54, COAL = 0x222226;
const WOOD = 0x8a5d34, WOOD2 = 0x6b4426, LOG = 0x93633a, LOGEND = 0xd8ae72, COBBLE = 0x8e877c, COPPER = 0x5c9c86;
const ROOF_T = 0.62;

const slateGable = (b: VoxelBuilder, r: Rect, y: number, ridgeX = r.w >= r.d): number =>
  gable(b, r.x, y, r.z, r.w, r.d, SLATE, { ridgeX, tint: ROOF_T, ridgeCol: SOOT, ridgeTint: 0 });

/** Slim domestic chimney with a pale pot. */
function pot(b: VoxelBuilder, x: number, y: number, z: number, h: number, puff = false): void {
  b.box(x, y, z, 1, h, 2, BRICK2);
  b.box(x, y + h, z, 1, 1, 2, SOOT);
  if (puff) b.box(x, y + h + 2, z, 2, 1, 2, 0xc0bdb8);
}

function gasLamp(b: VoxelBuilder, x: number, z: number, y = 0, h = 4): void {
  b.box(x, y, z, 1, h, 1, IRON);
  b.box(x, y + h, z, 1, 1, 1, LIT);
  b.box(x, y + h + 1, z, 1, 1, 1, IRON);
}

/** Brick walls with sash windows, a stone string course per two storeys and a front door. */
function brickBlock(
  b: VoxelBuilder, x: number, z: number, w: number, d: number, h: number, col = BRICK, o: { door?: boolean } = {},
): Rect {
  const r = block(b, x, 0, z, w, h, d, col);
  const rows = Math.max(1, Math.floor((h - 1) / 3));
  panes(b, r, 2, rows, 3, WIN, { lit: LIT, share: 0.28, gap: 3, h: 1.5 });
  for (let y = 4; y < h - 1; y += 6) ribbon(b, r, y, 0.5, STONE, 0, 0, 1);
  if (o.door !== false) door(b, r, WOOD2, 2, 3, 0, 0.9);
  return r;
}

const house: Gen = (b, { level, variant }) => {
  const v = variant % 2;
  if (level === 0) {
    if (v === 0) {
      const r = brickBlock(b, -5, -4, 9, 7, 5);
      slateGable(b, r, 5);
      pot(b, 2, 5, -2, 4, true);
      fenceRect(b, -7, -6, 14, 13, IRON, IRON, 1);
    } else {
      const a = brickBlock(b, -7, -5, 6, 9, 5, BRICK3);
      const c = brickBlock(b, 1, -3, 6, 9, 5, BRICK);
      slateGable(b, a, 5, false);
      slateGable(b, c, 5, false);
      pot(b, -6, 5, -3, 4, true);
      pot(b, 5, 5, -1, 4);
    }
    return;
  }
  if (level === 1) {
    if (v === 0) {
      // terrace row of three
      const r = brickBlock(b, -7, -4, 15, 9, 8, BRICK, { door: false });
      for (const u of [2, 7, 12]) onFace(b, r, 'pz', u - 1, 0, 2, 3, WOOD2, 0.9, 2);
      for (const u of [5, 10]) { onFace(b, r, 'pz', u - 0.5, 0, 1, 8, STONE2, 0, 3); onFace(b, r, 'nz', u - 0.5, 0, 1, 8, STONE2, 0, 3); }
      const top = slateGable(b, r, 8, true);
      for (const x of [-6, -2, 3]) pot(b, x, 10, -1, top - 8, x === 3);
    } else {
      const a = brickBlock(b, -7, -7, 14, 6, 7, BRICK2);
      const c = brickBlock(b, -7, 2, 14, 6, 7, BRICK);
      slateGable(b, a, 7, true);
      slateGable(b, c, 7, true);
      for (const x of [-5, 4]) { pot(b, x, 8, -5, 4); pot(b, x, 8, 4, 4, x > 0); }
      // washing line across the yard
      b.box(-6, 0, 0, 1, 4, 1, WOOD2); b.box(5, 0, 0, 1, 4, 1, WOOD2);
      b.box(-5, 3, 0, 10, 1, 1, 0xb8b0a0);
      b.box(-3, 1, 0, 2, 2, 1, 0xffffff, 0.8); b.box(1, 1, 0, 2, 2, 1, 0xe8e4d8);
    }
    return;
  }
  if (level === 2) {
    if (v === 0) {
      const r = brickBlock(b, -6, -5, 12, 10, 15, BRICK2);
      b.box(-7, 15, -6, 14, 1, 12, STONE);
      b.box(-6, 16, -5, 12, 2, 10, SLATE, ROOF_T);
      b.box(-5, 18, -4, 10, 1, 8, SLATE, ROOF_T);
      ribbon(b, r, 14, 1, STONE2, 0, 0, 2);
      for (const [x, z, h] of [[-5, -3, 6], [4, -3, 5], [-5, 1, 4], [4, 1, 6]]) pot(b, x, 18, z, h, x > 0 && z < 0);
      onFace(b, r, 'pz', 1, 4, 10, 1.5, 0xffffff, 1, 3); // painted shop sign
    } else {
      const a = brickBlock(b, -7, -7, 14, 7, 13, BRICK);
      slateGable(b, a, 13, true);
      const c = brickBlock(b, -7, 0, 7, 8, 10, BRICK3);
      slateGable(b, c, 10, false);
      for (const x of [-6, 0, 5]) pot(b, x, 14, -5, 5, x === 5);
      pot(b, -6, 11, 3, 4);
      crate(b, 2, 3); barrel(b, 5, 2); gasLamp(b, 4, 6);
    }
    return;
  }
  // level 3: the big Victorian blocks
  if (v === 0) {
    const g = block(b, -7, 0, -6, 13, 4, 12, STONE);
    panes(b, g, 0.5, 1, 3, LIT, { w: 2, h: 2, gap: 4 });
    ribbon(b, g, 3, 1, 0xffffff, 1, 0, 2); // awning band
    const r = block(b, -7, 4, -6, 13, 16, 12, BRICK);
    panes(b, r, 5, 5, 3, WIN, { lit: LIT, share: 0.3, gap: 3, h: 1.5 });
    ribbon(b, r, 9, 0.5, STONE, 0, 0, 1); ribbon(b, r, 15, 0.5, STONE, 0, 0, 1);
    b.box(-8, 20, -7, 15, 1, 14, STONE);
    const m = block(b, -7, 21, -6, 13, 3, 12, SLATE, ROOF_T);
    panes(b, m, 21.5, 1, 3, LIT, { w: 1.5, h: 1.5, gap: 4, lit: STONE, share: 0.5 });
    b.box(-6, 24, -5, 11, 1, 10, SOOT);
    for (const [x, z, h] of [[-6, -4, 5], [4, -4, 4], [-6, 2, 3], [4, 2, 5]]) pot(b, x, 25, z, h, x > 0 && z > 0);
  } else {
    // loft warehouse with a corner clock turret and a roof water tank
    const r = block(b, -7, 0, -6, 11, 19, 11, BRICK2);
    fins(b, r, 2, 15, WIN, 3, 0, 0);
    ribbons(b, r, 5, 4, 4, 1, BRICK2, 0, 0, 1);
    ribbon(b, r, 0, 1, STONE2, 0, 0, 2);
    door(b, r, WOOD2, 3, 4, 1, 0.9, 3);
    b.box(-8, 19, -7, 13, 1, 13, STONE);
    for (const [x, z] of [[-6, -5], [-2, -5], [-6, -1], [-2, -1]]) b.box(x, 20, z, 1, 3, 1, IRON);
    disc(b, -3, 23, -2, 4, 5, WOOD);
    disc(b, -3, 25, -2, 4, 1, IRON);
    cone(b, -3, 28, -2, 4, 3, SOOT);
    const t = block(b, 1, 0, 1, 6, 24, 6, BRICK);
    panes(b, t, 3, 5, 3.5, LIT, { gap: 3, h: 1.5, lit: WIN, share: 0.5 });
    b.box(0, 24, 0, 8, 1, 8, STONE);
    const c = block(b, 1, 25, 1, 6, 4, 6, BRICK3);
    panes(b, c, 25.5, 1, 3, LIT, { gap: 3, h: 2.5, lit: WIN, share: 0.5 });
    hip(b, 1, 29, 1, 6, 6, SLATE, { tint: 0.85, rise: 2 });
  }
};

/** Steam traction engine facing +x (7 long, 4 wide). */
function tractionEngine(b: VoxelBuilder, x: number, z: number): void {
  b.box(x, 0, z - 1, 3, 3, 1, COAL); b.box(x, 0, z + 3, 3, 3, 1, COAL);
  b.box(x + 5, 0, z, 2, 2, 1, COAL); b.box(x + 5, 0, z + 2, 2, 2, 1, COAL);
  b.box(x + 2, 1, z, 5, 2, 3, 0x2e5a44);
  b.box(x, 2, z, 2, 2, 3, 0x2e5a44, 0.8);
  b.box(x, 6, z - 1, 3, 1, 5, SOOT);
  b.box(x, 4, z - 1, 1, 2, 1, IRON); b.box(x, 4, z + 3, 1, 2, 1, IRON);
  b.box(x + 5, 3, z + 1, 1, 4, 1, SOOT);
  b.box(x + 5, 8, z + 1, 2, 1, 2, 0xc0bdb8);
}

/** Iron wind pump with a four-blade wheel facing +z. */
function windPump(b: VoxelBuilder, cx: number, cz: number, h = 10): void {
  lattice(b, cx, 0, cz, 2, h, IRON);
  b.box(cx - 1, h, cz, 2, 2, 1, SOOT);
  b.box(cx - 3, h, cz + 1, 6, 1, 1, 0xd8dce0); b.box(cx - 1, h - 3, cz + 1, 1, 7, 1, 0xd8dce0);
  b.box(cx - 1, h, cz - 2, 1, 2, 2, 0xffffff, 1);
}

const farm: Gen = (b, { level, variant }) => {
  const [c1, c2] = CROPS[variant % 3];
  field(b, -8, -8, 10, 11, c1, c2);
  const barn = block(b, 2, 0, -1, 6, 5, 7, 0x9c3428);
  door(b, barn, 0xe8e0cc, 4, 4, 0, 0, 1); door(b, barn, 0x5a1e18, 2, 3, 0, 0, 2);
  gable(b, 2, 5, -1, 6, 7, SLATE, { ridgeX: false, tint: ROOF_T });
  if (level >= 1) {
    disc(b, 5, 0, -5, 2, 9, 0xc8ccd0);
    disc(b, 5, 3, -5, 2, 1, IRON); disc(b, 5, 6, -5, 2, 1, IRON);
    dome(b, 5, 9, -5, 2, 0x8a9096);
  }
  if (level >= 2) tractionEngine(b, -6, 4);
  else haystack(b, -4, 5, 0, 2);
  if (level >= 3) {
    // one wind pump per crop rotation is plenty; the other fields just stack more hay
    if (variant % 3 === 0) windPump(b, -5, -5, 11);
    else haystack(b, -5, -5, 1, 2);
    haystack(b, 4, 7, 0, 1);
  }
};

const pasture: Gen = (b, { level, variant }) => {
  fenceRect(b, -8, -8, 16, 16, 0xd8d2c0, IRON, 2);
  const v = variant % 3;
  const spots: [number, number][] = [[-6, -5], [-1, -1], [-5, 3]];
  if (level >= 1) spots.push([0, 4]);
  spots.forEach(([x, z], i) => {
    if (v === 0) sheep(b, x, z, 0, FLEECE[i % 3]);
    else if (v === 1) cow(b, x - 1, z, 0, i % 2 ? 0x6b4a2e : 0x2a2420);
    else horse(b, x, z, 0, i % 2 ? 0x7a4a2a : 0x3a2a22);
  });
  const shed = brickBlock(b, 1, -7, 6, 6, 4);
  slateGable(b, shed, 4, true);
  if (level >= 1) pot(b, 5, 5, -5, 3, true);
  if (level >= 2) { disc(b, -2, 0, -5, 2, 2, IRON); paint(b, -3, -6, 2, 2, 0x4a8ed0, 2); }
  if (level >= 3) windPump(b, 5, 3, 10);
};

function logPile(b: VoxelBuilder, x: number, z: number, n: number, len: number): void {
  for (let i = 0; i < n; i++) b.box(x + i * 2, 0, z, 2, 2, len, i % 2 ? LOG : 0x84552d);
  for (let i = 0; i < n - 1; i++) b.box(x + 1 + i * 2, 2, z, 2, 2, len, i % 2 ? 0x84552d : LOG);
  for (let i = 0; i < n; i++) b.decal('pz', z + len, x + i * 2, 0, 2, 2, LOGEND);
  for (let i = 0; i < n - 1; i++) b.decal('pz', z + len, x + 1 + i * 2, 2, 2, 2, LOGEND);
}

const lumber_camp: Gen = (b, { level }) => {
  const eng = brickBlock(b, -8, -7, 6, 7, 6);
  slateGable(b, eng, 6, false);
  stack(b, -7, 0, -7, 2, 13 + level * 2, BRICK2, STONE, SOOT, level >= 1 ? 2 : 1);
  // open sawing shed
  for (const x of [-1, 3, 7]) for (const z of [-7, -1]) b.box(x, 0, z, 1, 5, 1, IRON);
  b.box(-2, 5, -8, 10, 1, 9, SLATE, ROOF_T);
  b.box(-1, 6, -6, 8, 1, 5, SLATE, ROOF_T);
  b.box(0, 0, -5, 6, 2, 2, WOOD2);
  hoop(b, 3, 3, -3, 2, 1, 0xdce0e6);
  logPile(b, -7, 2, level >= 2 ? 4 : 3, 5);
  paint(b, 1, 1, 7, 6, 0xd8c08a);
  if (level >= 2) {
    // rail wagon of timber
    paint(b, -8, 6.5, 16, 0.5, IRON, 0.05);
    b.box(2, 1, 4, 6, 1, 3, IRON); b.box(2, 0, 6, 1, 1, 1, COAL); b.box(6, 0, 6, 1, 1, 1, COAL);
    b.box(2, 2, 4, 6, 2, 3, LOG); onFace(b, { x: 2, z: 4, w: 6, d: 3 }, 'px', 0, 2, 3, 2, LOGEND);
  }
  if (level >= 3) logPile(b, 0, 0, 3, 3);
};

const mine: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x6c625a);
  // pit head gear
  const h = 11 + level * 3;
  lattice(b, -3, 0, -3, 4, h, IRON);
  hoop(b, -3, h + 3, -3, 3, 1, 0xc8ccd4);
  b.box(-4, h + 2, -3, 2, 2, 1, SOOT);
  b.box(-6, h, -4, 6, 1, 3, 0xffffff, 0.9);
  b.box(-5, 0, -5, 4, 3, 4, DARK);
  // winding house and its stack
  const w = brickBlock(b, 1, -7, 7, 6, 5);
  slateGable(b, w, 5, true);
  stack(b, 4, 0, -7, 2, 13 + level * 2, BRICK, STONE, SOOT, 2);
  // spoil heaps and rails
  steppedPyramid(b, 4, 0, 4, 6, 6, 3, 1, 1, COAL, 0x34343a);
  paint(b, -8, 3, 9, 0.5, 0xb8bcc4, 0.05); paint(b, -8, 5.5, 9, 0.5, 0xb8bcc4, 0.05);
  for (let i = 0; i <= Math.min(2, level); i++) {
    b.box(-7 + i * 4, 1, 3, 3, 2, 3, IRON); b.box(-7 + i * 4, 3, 3, 3, 1, 3, i === 1 ? 0xd89a3a : COAL);
  }
  if (level >= 2) steppedPyramid(b, -5, 0, -6, 4, 4, 2, 1, 1, COAL, 0x34343a);
  if (level >= 3) stack(b, 1, 0, 0, 2, 12, BRICK2, 0xffffff, SOOT, 1, 1);
};

/** Small side-wheel paddle steamer moored along z. */
function riverSteamer(b: VoxelBuilder): void {
  b.box(3, 0, -6, 4, 2, 11, SOOT);
  b.box(4, 0, 5, 2, 2, 1, SOOT);
  b.box(3, 2, -5, 4, 1, 10, 0xe8e0cc);
  b.box(2, 0, -2, 1, 3, 4, 0xa83a2e);
  b.box(4, 3, -4, 2, 2, 4, 0xe8e0cc);
  b.box(4, 3, 1, 2, 5, 2, 0xffffff, 1);
  b.box(4, 8, 1, 2, 1, 2, SOOT);
  smoke(b, 4, 9, 0, 2);
}

const dock: Gen = (b, { level }) => {
  waterPatch(b, 1, -8, 7, 16);
  const quay = block(b, -8, 0, -8, 9, 2, 16, STONE2);
  ribbon(b, quay, 1, 0.5, STONE, 0, 0, 1);
  for (let z = -6; z < 8; z += 4) b.box(0, 2, z, 1, 1, 1, IRON);
  riverSteamer(b);
  b.oy = 2;
  const wh = brickBlock(b, -8, -7, 6, level >= 1 ? 9 : 7, level >= 2 ? 6 : 5);
  slateGable(b, wh, wh.d >= 9 && level >= 2 ? 6 : level >= 2 ? 6 : 5, false);
  // iron crane
  const ch = level >= 3 ? 11 : 8;
  b.box(-2, 0, 3, 2, 1, 2, SOOT);
  b.box(-2, 1, 3, 1, ch, 1, IRON);
  b.box(-3, ch + 1, 3, 8, 1, 1, IRON);
  b.box(4, ch - 3, 3, 1, 4, 1, 0xa0a4ac);
  crate(b, 3, 2, ch - 6);
  crate(b, -7, 4); barrel(b, -4, 5);
  if (level >= 2) { crate(b, -6, 4, 2); sack(b, -4, 2); gasLamp(b, -1, -3); }
  if (level >= 3) stack(b, -8, 0, 3, 2, 12, BRICK2, STONE, SOOT, 1);
  b.oy = 0;
};

/** Arched iron-and-glass shed running along x. Returns top y. */
function glassArch(b: VoxelBuilder, x: number, y: number, z: number, w: number, d: number): number {
  const prof = [2, 1, 1, 1]; // step heights from the eaves up
  let yy = y, ins = 0;
  for (let i = 0; i < prof.length && d - 2 * ins > 0; i++) {
    const r = block(b, x, yy, z + ins, w, prof[i], d - 2 * ins, GLASS);
    fins(b, r, yy, prof[i], IRON, 3, 0, 0, 0.5);
    paint(b, x, z + ins, w, 0.5, IRON, yy + prof[i]);
    paint(b, x, z + d - ins - 0.5, w, 0.5, IRON, yy + prof[i]);
    yy += prof[i];
    ins += i === 0 ? 1 : 2;
  }
  return yy;
}

const market: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, COBBLE);
  for (let i = 0; i < 10; i++) paint(b, -8 + ((i * 5) % 15), -8 + ((i * 7) % 15), 1, 1, 0x767064, 0.03);
  const stall = (x: number, z: number, tintAwn: boolean): void => {
    b.box(x, 0, z, 5, 2, 2, WOOD);
    for (let g = 0; g < 4; g++) b.box(x + g + 0.4, 2, z + 1, 1, 1, 1, [0xd0403a, 0xe0b848, 0x4a86c0, 0x5aa83e][g]);
    b.box(x, 0, z - 1, 1, 5, 1, IRON); b.box(x + 4, 0, z - 1, 1, 5, 1, IRON);
    b.box(x, 5, z - 1, 5, 1, 4, tintAwn ? 0xffffff : 0xeee4cc, tintAwn ? 1 : 0);
  };
  if (level === 0) {
    stall(-6, -4, true); stall(1, -4, false); stall(-3, 3, true);
    gasLamp(b, 5, 4, 0, 5); barrel(b, 3, 2); crate(b, -7, 3);
    return;
  }
  const w = [0, 12, 14, 16][level], d = [0, 8, 9, 10][level];
  const x = -w / 2, z = -7;
  const base = block(b, x, 0, z, w, 2, d, BRICK);
  ribbon(b, base, 1.5, 0.5, STONE, 0, 0, 1);
  const wall = block(b, x, 2, z, w, 3, d, GLASS);
  fins(b, wall, 2, 3, IRON, 2.5, 0, 0, 0.5);
  door(b, base, DARK, 4, 2, 0, 0, 2);
  onFace(b, wall, 'pz', w / 2 - 2, 2, 4, 2, DARK, 0, 1);
  b.box(x, 5, z, w, 1, d, 0xffffff, 0.9);
  const top = glassArch(b, x, 6, z, w, d);
  b.box(x, top, z + Math.floor(d / 2) - 1, w, 1, 2, SLATE, ROOF_T);
  if (level >= 2) {
    const c = block(b, -2, 5, z + d - 1, 4, 5, 2, STONE);
    onFace(b, c, 'pz', 0.5, 6.5, 3, 3, 0xf4f0e0, 0, 1);
    onFace(b, c, 'pz', 1.75, 7.5, 0.5, 1.5, DARK, 0, 2);
    hip(b, -2, 10, z + d - 2, 4, 4, SLATE, { tint: 0.85 });
  }
  if (level >= 3) {
    const l = block(b, -2, top + 1, z + 3, 4, 2, 4, GLASS);
    fins(b, l, top + 1, 2, IRON, 2, 0, 0, 0.5);
    dome(b, 0, top + 3, z + 5, 2, COPPER, 0.5);
  }
  stall(-7, d - 5, true); stall(2, d - 5, false);
  gasLamp(b, -1, 7, 0, 4);
};

/** Factory shed with a sawtooth north-light roof; teeth run along x. */
function sawtooth(b: VoxelBuilder, x: number, z: number, w: number, d: number, h: number): void {
  const r = block(b, x, 0, z, w, h, d, BRICK);
  panes(b, r, 1.5, 1, 3, LIT, { w: 1.5, h: 2.5, gap: 3, lit: WIN, share: 0.5 });
  for (let k = 0; k + 4 <= w; k += 4) {
    b.box(x + k, h, z, 4, 1, d, SLATE, ROOF_T);
    b.box(x + k, h + 1, z, 3, 1, d, SLATE, ROOF_T);
    b.box(x + k, h + 2, z, 1, 1, d, SLATE, ROOF_T);
    b.decal('nx', x + k, z, h + 1, d, 2, GLASS);
  }
}

const workshop: Gen = (b, { level }) => {
  sawtooth(b, -8, -4, level >= 1 ? 12 : 8, 10, level >= 2 ? 6 : 5);
  stack(b, 4, 0, -7, 3, 16 + level * 4, BRICK2, STONE, SOOT, 2);
  const boiler = brickBlock(b, 3, -3, 5, 6, 4, BRICK2, { door: false });
  b.box(3, 4, -3, 5, 1, 6, SOOT);
  onFace(b, boiler, 'pz', 1, 0, 2, 2, 0xf08a28, 0, 2);
  if (level >= 2) stack(b, -7, 0, -7, 2, 15 + level * 2, BRICK, 0xffffff, SOOT, 1, 1);
  if (level >= 3) { stack(b, -2, 0, -7, 2, 18, BRICK, STONE, SOOT, 2); disc(b, 5, 5, 0, 2, 3, IRON); }
  steppedPyramid(b, 5, 0, 5, 4, 4, 2, 1, 1, COAL);
  crate(b, -6, 6); barrel(b, -2, 6);
};

function ironSilo(b: VoxelBuilder, cx: number, cz: number, r: number, h: number, tint: number): void {
  disc(b, cx, 0, cz, r, h, 0x9aa0a6);
  for (let y = 2; y < h; y += 3) disc(b, cx, y, cz, r, 1, 0x6e747c);
  cone(b, cx, h, cz, r, r, SLATE, tint);
  b.box(cx, h + r, cz, 1, 1, 1, IRON);
}

const granary: Gen = (b, { level }) => {
  const h = 7 + Math.min(level, 2) * 2;
  const r = brickBlock(b, -7, -7, 9, level >= 1 ? 9 : 11, h, BRICK2);
  slateGable(b, r, h, false);
  // hoist beam over the loading door
  const front = r.z + r.d;
  onFace(b, r, 'pz', 3.5, h - 4, 2, 3, WOOD2, 0, 3);
  b.box(-3, h + 1, front - 1, 1, 1, 3, IRON);
  b.box(-3, h - 2, front + 1, 1, 3, 1, 0xb8b0a0);
  sack(b, -4, front, h - 4);
  sack(b, 2, 4); sack(b, 0, 5, 0, 0xe0d0a8); sack(b, 5, 5);
  if (level >= 1) ironSilo(b, 5, -4, 3, 10 + level * 2, ROOF_T);
  if (level >= 2) ironSilo(b, 5, 2, 2, 8 + level, ROOF_T);
  if (level >= 3) { ironSilo(b, -5, 5, 2, 9, ROOF_T); b.box(2, h + 2, -5, 3, 1, 1, IRON); }
};

/** Gothic revival church: nave along z, tower(s) at the front. */
function church(b: VoxelBuilder, level: number): void {
  const nh = 6 + level;
  const nave = block(b, -4, 0, -7, 8, nh, 11, level >= 2 ? STONE : BRICK);
  panes(b, nave, 2, 1, 3, LIT, { w: 1, h: nh - 3, gap: 3, lit: WIN, share: 0.45 });
  gable(b, -4, nh, -7, 8, 11, SLATE, { ridgeX: false, rise: 2, tint: 0.85 });
  if (level >= 2) {
    for (const x of [-7, 4]) {
      const a = block(b, x, 0, -6, 3, 5, 9, STONE2);
      panes(b, a, 1.5, 1, 3, LIT, { h: 2, gap: 3, lit: WIN, share: 0.4 });
      b.box(x, 5, -6, 3, 1, 9, SLATE, 0.85);
    }
    for (const z of [-6, -3, 0]) { b.box(-8, 0, z, 1, 4, 1, STONE); b.box(7, 0, z, 1, 4, 1, STONE); }
  }
  const th = 10 + level * 3;
  const spire = (x: number, w: number): void => {
    const t = block(b, x, 0, 2, w, th, 5, level >= 2 ? STONE : BRICK2);
    onFace(b, t, 'pz', (w - 3) / 2, th - 5, 3, 3, 0xf6f2e2);
    onFace(b, t, 'pz', w / 2 - 0.25, th - 4, 0.5, 1.5, DARK, 0, 1);
    onFace(b, t, 'pz', (w - 1) / 2, th - 10, 1, 3, WIN);
    door(b, t, WOOD2, 2, 4, 0, 0, 1);
    b.box(x - 1, th, 1, w + 2, 1, 7, STONE);
    for (const [px, pz] of [[x - 1, 1], [x + w, 1], [x - 1, 7], [x + w, 7]]) b.box(px, th + 1, pz, 1, 2, 1, STONE);
    let y = th + 1;
    for (const [sw, sh] of [[w - 1, 2], [w - 2 > 1 ? w - 2 : 2, 3], [2, 3]]) {
      b.cbox(x + w / 2, y, 4.5, sw, sh, sw, SLATE, 0.9);
      y += sh;
    }
    b.box(x + Math.floor(w / 2), y, 4, 1, 3, 1, GOLD);
  };
  if (level >= 3) { spire(-7, 5); spire(2, 5); onFace(b, nave, 'pz', 3, nh - 4, 2, 2, 0x7ab0e0, 0, 1); }
  else spire(-3, 6);
}

const temple: Gen = (b, { level }) => church(b, level);

const shrine: Gen = (b, { level }) => {
  const plinth = block(b, -6, 0, -6, 12, 1, 12, STONE2);
  ribbon(b, plinth, 0, 0.5, STONE, 0, 0, 1);
  b.oy = 1;
  const r = block(b, -4, 0, -5, 8, 5 + (level >= 2 ? 1 : 0), 8, STONE);
  const h = 5 + (level >= 2 ? 1 : 0);
  panes(b, r, 1.5, 1, 3, LIT, { w: 1, h: 2.5, gap: 3 });
  door(b, r, 0xffffff, 2, 3, 0, 1);
  gable(b, -4, h, -5, 8, 8, SLATE, { ridgeX: false, rise: 2, tint: 0.9 });
  b.box(-2, h + 3, 0, 4, 3, 3, STONE);
  let y = h + 6;
  cone(b, 0, y, 1, 2, 4 + level, SLATE, 0.9);
  y += 4 + level;
  b.box(0, y, 1, 1, 2, 1, GOLD);
  b.oy = 0;
  gasLamp(b, -6, 5, 1); gasLamp(b, 5, 5, 1);
  if (level >= 2) flag(b, -6, 1, -6, 8);
  if (level >= 3) flag(b, 4, 1, -6, 8);
};

/** Row of white stone columns standing in front of a wall facing +z. */
function colonnade(b: VoxelBuilder, x: number, z: number, w: number, h: number, every = 3): void {
  b.box(x, 0, z, w, 1, 2, STONE2);
  for (let u = 0; u < w; u += every) b.box(x + u, 1, z + 1, 1, h - 1, 1, 0xece4d2);
  b.box(x, h, z, w, 1, 2, 0xece4d2);
}

function civicBlock(b: VoxelBuilder, x: number, z: number, w: number, d: number, h: number, col = STONE): Rect {
  const r = block(b, x, 0, z, w, h, d, col);
  panes(b, r, 2, Math.max(1, Math.floor((h - 1) / 3)), 3, WIN, { lit: LIT, share: 0.3, h: 1.5 });
  b.box(x, h, z, w, 1, d, STONE2);
  return r;
}

const palace: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, COBBLE);
  if (level === 0) {
    civicBlock(b, -6, -6, 12, 9, 7);
    colonnade(b, -5, 3, 10, 6);
    gable(b, -6, 8, -6, 12, 11, SLATE, { ridgeX: false, tint: 0.8, inset: 2 });
    flag(b, 0, 11, -2, 7, 0xffffff, 4, 3, IRON);
    return;
  }
  civicBlock(b, -5, -6, 10, 9, 8 + level);
  colonnade(b, -5, 3, 10, 7);
  gable(b, -5, 8, 3, 10, 2, STONE, { ridgeX: false, inset: 2, tint: 0.5 });
  if (level >= 2) {
    for (const x of [-8, 5]) {
      civicBlock(b, x, -7, 3, 13, 7, BRICK3);
      b.box(x, 8, -7, 3, 1, 13, SLATE, ROOF_T);
      b.box(x + 1, 9, -6, 1, 1, 11, SLATE, ROOF_T);
    }
  } else civicBlock(b, -8, -5, 3, 7, 6, BRICK3);
  const base = 9 + level;
  if (level < 3) {
    const th = level === 1 ? 7 : 9;
    const t = block(b, -3, base, -4, 6, th, 6, STONE);
    for (const s of ['pz', 'px'] as const) { onFace(b, t, s, 1.5, base + th - 4, 3, 3, 0xf6f2e2); onFace(b, t, s, 2.75, base + th - 3, 0.5, 1.5, DARK, 0, 1); }
    b.box(-4, base + th, -5, 8, 1, 8, STONE2);
    hip(b, -3, base + th + 1, -4, 6, 6, SLATE, { rise: 2, tint: 0.9, capCol: GOLD, capTint: 0 });
    flag(b, 0, base + th + 6, -1, 5, 0xffffff, 4, 3, IRON);
  } else {
    // great iron-and-glass dome on a drum
    disc(b, 0, base, -2, 5, 3, STONE);
    for (let i = -3; i <= 3; i += 2) { b.decal('pz', 3, i, base + 0.5, 1, 2, WIN); b.decal('px', 5, -2 + i, base + 0.5, 1, 2, WIN); }
    disc(b, 0, base + 3, -2, 5, 1, 0xffffff, 1);
    const top = dome(b, 0, base + 4, -2, 5, GLASS, 0);
    for (let i = 0; i < 5; i++) b.box(-1, top - 5 + i, -3 + (4 - i), 2, 1, 1, IRON);
    block(b, -1, top, -3, 2, 2, 2, STONE);
    cone(b, 0, top + 2, -2, 1, 3, COPPER);
    b.box(0, top + 5, -2, 1, 2, 1, GOLD);
    flag(b, -7, 9, 4, 8, 0xffffff, 3, 2, IRON);
    flag(b, 4, 9, -6, 8, 0xffffff, 3, 2, IRON);
  }
  gasLamp(b, -7, 7); gasLamp(b, 2, 7);
};

/** Cannon pointing toward +x. */
function cannon(b: VoxelBuilder, x: number, z: number, y = 0): void {
  b.box(x + 1, y, z - 1, 2, 2, 1, WOOD2); b.box(x + 1, y, z + 1, 2, 2, 1, WOOD2);
  b.box(x, y + 1, z, 5, 1, 1, COAL);
}

const fort: Gen = (b, { level }) => {
  const h = 2 + Math.min(level, 2);
  // earthwork ramparts faced with brick, with projecting corner bastions
  for (const [x, z, w, d] of [[-6, -6, 12, 2], [-6, 4, 4, 2], [2, 4, 4, 2], [-6, -4, 2, 8], [4, -4, 2, 8]]) {
    const r = block(b, x, 0, z, w, h, d, BRICK2);
    ribbon(b, r, h - 0.5, 0.5, STONE, 0, 0, 1);
    paint(b, x, z, w, d, 0x6c8c48, h);
  }
  for (const [x, z] of [[-8, -8], [4, -8], [-8, 4], [4, 4]]) {
    const r = block(b, x, 0, z, 4, h + 1, 4, BRICK);
    ribbon(b, r, h + 0.5, 0.5, STONE, 0, 0, 1);
    paint(b, x, z, 4, 4, 0x7c9c52, h + 1);
  }
  cannon(b, 3, -6, h + 1);
  if (level >= 1) cannon(b, 3, 6, h + 1);
  if (level <= 1) {
    const r = brickBlock(b, -3, -3, 6, 6, level === 0 ? 4 : 6, BRICK3);
    slateGable(b, r, level === 0 ? 4 : 6, true);
    flag(b, -2, level === 0 ? 6 : 8, 0, 7, 0xffffff, 4, 3, IRON);
    return;
  }
  const kh = level === 2 ? 6 : 9;
  const k = block(b, -3, 0, -3, 7, kh, 7, STONE2);
  panes(b, k, kh - 3, 1, 3, DARK, { w: 1.5, h: 1, gap: 3 });
  ribbon(b, k, kh - 1, 1, 0xffffff, 1, 0, 1);
  disc(b, 0, kh, 0, 3, 2, IRON);
  dome(b, 0, kh + 2, 0, 2, 0x565e66);
  b.box(2, kh + 1, 0, 5, 1, 1, COAL);
  flag(b, -3, kh, -3, 9, 0xffffff, 4, 3, IRON);
  if (level >= 3) {
    disc(b, -6, h + 1, -6, 2, 2, IRON); b.box(-5, h + 2, -6, 4, 1, 1, COAL);
    stack(b, 2, kh, -3, 2, 6, SOOT, STONE, COAL, 1);
  }
};

const barracks: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xa89a7a);
  const h = 6 + (level >= 2 ? 2 : 0);
  const r = brickBlock(b, -8, -8, 16, 6, h, BRICK);
  slateGable(b, r, h, true);
  pot(b, -6, h + 1, -6, 4); pot(b, 4, h + 1, -6, 4, true);
  if (level >= 1) {
    const wg = brickBlock(b, 3, -2, 5, 8, 6, BRICK3);
    slateGable(b, wg, 6, false);
  }
  // drill squad in tinted coats
  const n = 2 + Math.min(level, 2);
  for (let i = 0; i < n; i++) {
    person(b, -6 + i * 3, 1, { body: 0xffffff, bodyTint: 1, hat: COAL, head: SKIN, legs: 1 });
    b.box(-5 + i * 3, 1, 3, 1, 5, 1, WOOD2);
  }
  cannon(b, -7, 6);
  flag(b, -1, 0, 6, 12, 0xffffff, 5, 3, IRON);
  if (level >= 2) cannon(b, 2, 6);
  if (level >= 3) {
    brickBlock(b, -8, -2, 4, 3, 12, BRICK2, { door: false });
    b.box(-8, 12, -2, 4, 1, 3, STONE);
    hip(b, -8, 13, -2, 4, 3, SLATE, { tint: 0.9 });
  }
};

const library: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, COBBLE);
  const w = [10, 12, 14, 14][level];
  const h = 6 + (level >= 2 ? 1 : 0);
  civicBlock(b, -w / 2, -3, w, 7, h);
  colonnade(b, -4, 4, 8, h - 1);
  gable(b, -4, h, 4, 8, 2, STONE, { ridgeX: false, inset: 2, tint: 0.7 });
  const r = level >= 2 ? 5 : level === 1 ? 4 : 3;
  disc(b, 0, 0, -3, r, h + 3, STONE);
  disc(b, 0, h + 2, -3, r, 1, 0xffffff, 0.9);
  const top = dome(b, 0, h + 3, -3, r, COPPER, 0.35);
  b.box(-1, top, -4, 2, 2, 2, GLASS);
  b.box(0, top + 2, -4, 1, 2, 1, GOLD);
  if (level >= 2) { gasLamp(b, -7, 6); gasLamp(b, 6, 6); }
  if (level >= 3) {
    for (const x of [-8, 5]) { const s = civicBlock(b, x, -7, 3, 10, 9, BRICK3); slateGable(b, s, 10, false); }
  }
};

const monument: Gen = (b, { variant }) => {
  switch (variant % 6) {
    case 0: { // wrought-iron exhibition tower
      paint(b, -8, -8, 16, 16, COBBLE);
      for (const [x, z] of [[-7, -7], [4, -7], [-7, 4], [4, 4]]) { b.box(x, 0, z, 3, 3, 3, IRON); b.box(x < 0 ? x + 1 : x, 3, z < 0 ? z + 1 : z, 2, 3, 2, IRON); }
      b.box(-6, 6, -6, 12, 1, 12, 0xffffff, 0.9);
      lattice(b, 0, 7, 0, 4, 9, IRON);
      b.box(-3, 16, -3, 6, 1, 6, 0xffffff, 0.9);
      lattice(b, 0, 17, 0, 2, 9, IRON);
      b.box(-2, 26, -2, 4, 2, 4, STONE);
      b.box(-1, 28, -1, 2, 1, 2, IRON);
      b.box(0, 29, 0, 1, 4, 1, IRON);
      b.box(0, 33, 0, 1, 1, 1, LIT);
      break;
    }
    case 1: { // bronze statesman on a tall pedestal
      steppedPyramid(b, 0, 0, 0, 12, 12, 3, 1, 1, STONE2, STONE);
      const p = block(b, -3, 3, -3, 6, 8, 6, STONE);
      onFace(b, p, 'pz', 1, 5, 4, 3, 0xffffff, 1);
      b.box(-4, 11, -4, 8, 1, 8, STONE2);
      const BRONZE = 0x587c68, BRONZE2 = 0x466455;
      b.box(-2, 12, -1, 2, 4, 2, BRONZE2); b.box(0, 12, -1, 2, 4, 2, BRONZE2);
      b.box(-3, 16, -2, 6, 5, 4, BRONZE);
      b.box(-1, 21, -1, 3, 3, 3, BRONZE2);
      b.box(-1, 24, -1, 3, 2, 3, BRONZE);
      b.box(3, 19, 0, 3, 2, 2, BRONZE);
      b.box(5, 18, 0, 1, 9, 1, GOLD);
      for (const [x, z] of [[-7, -7], [6, -7], [-7, 6], [6, 6]]) gasLamp(b, x, z);
      break;
    }
    case 2: { // victory column
      steppedPyramid(b, 0, 0, 0, 14, 14, 3, 1, 1, STONE2, STONE);
      b.box(-3, 3, -3, 6, 4, 6, STONE);
      disc(b, 0, 7, 0, 2, 17, 0xe0d6c0);
      for (const y of [11, 16, 21]) disc(b, 0, y, 0, 2, 1, 0xffffff, 0.9);
      b.box(-3, 24, -3, 6, 1, 6, STONE2);
      b.box(-1, 25, -1, 2, 4, 2, GOLD);
      b.box(-4, 28, -1, 3, 1, 1, GOLD); b.box(1, 28, -1, 3, 1, 1, GOLD);
      b.box(-1, 29, -1, 2, 2, 2, GOLD);
      break;
    }
    case 3: { // great clock tower
      steppedPyramid(b, 0, 0, 0, 12, 12, 2, 1, 1, STONE2);
      const s = block(b, -3, 2, -3, 6, 18, 6, BRICK3);
      fins(b, s, 4, 14, STONE, 2, 0, 0, 0.5);
      const c = block(b, -4, 20, -4, 8, 6, 8, STONE);
      for (const side of ['pz', 'px', 'nz', 'nx'] as const) {
        onFace(b, c, side, 1.5, 20.5, 5, 5, 0xf6f2e2);
        onFace(b, c, side, 3.75, 22.5, 0.5, 2.5, DARK, 0, 1);
        onFace(b, c, side, 4.25, 22.5, 1.5, 0.5, DARK, 0, 1);
      }
      b.box(-4, 26, -4, 8, 1, 8, GOLD);
      hip(b, -3, 27, -3, 6, 6, SLATE, { rise: 2, tint: 0.9, capCol: GOLD, capTint: 0 });
      break;
    }
    case 4: { // the first locomotive, on a plinth
      const p = block(b, -8, 0, -5, 16, 3, 10, STONE);
      ribbon(b, p, 1, 1, STONE2, 0, 1, 1);
      onFace(b, p, 'pz', 5, 0.5, 6, 2, 0xffffff, 1, 2);
      paint(b, -8, -2, 16, 1, IRON, 3.02); paint(b, -8, 1, 16, 1, IRON, 3.02);
      for (const x of [-6, -2, 2]) { b.box(x, 3, -3, 3, 3, 1, 0xa83a2e); b.box(x, 3, 2, 3, 3, 1, 0xa83a2e); }
      b.box(-6, 5, -2, 12, 1, 4, IRON);
      b.box(-2, 6, -2, 8, 4, 4, COAL);
      for (const x of [0, 3]) b.box(x, 6, -2, 1, 4, 4, GOLD);
      b.box(-6, 6, -3, 4, 6, 6, 0x2e5a44, 0.7);
      b.decal('pz', 3, -5, 9, 2, 2, LIT);
      b.box(-7, 12, -3, 6, 1, 6, SOOT);
      b.box(3, 10, -1, 2, 4, 2, SOOT); b.box(3, 14, -1, 2, 1, 2, GOLD);
      smoke(b, 2, 15, -1, 3);
      break;
    }
    default: { // memorial arch
      b.box(-8, 0, -4, 16, 1, 8, STONE2);
      const l = block(b, -7, 1, -3, 4, 14, 6, STONE), r = block(b, 3, 1, -3, 4, 14, 6, STONE);
      ribbon(b, l, 8, 1, STONE2); ribbon(b, r, 8, 1, STONE2);
      b.box(-7, 15, -3, 14, 5, 6, STONE);
      b.box(-8, 20, -4, 16, 1, 8, STONE2);
      b.box(-3, 13, -3, 1, 2, 6, STONE); b.box(2, 13, -3, 1, 2, 6, STONE);
      b.box(-5, 21, -2, 10, 2, 4, STONE);
      b.box(-2, 23, -1, 4, 2, 2, COPPER);
      b.box(-1, 25, -1, 2, 2, 2, COPPER);
      b.decal('pz', 3, -5, 16, 10, 3, 0xffffff, 1);
      b.box(-2, 6, 0, 4, 7, 1, 0xffffff, 1);
      gasLamp(b, -8, 5); gasLamp(b, 7, 5);
      break;
    }
  }
};

const tomb: Gen = (b, { variant }) => {
  const stone = (x: number, z: number, h: number): void => { b.box(x, 0, z, 2, h, 1, STONE); b.box(x, 0, z + 1, 2, 1, 2, 0x5a8040); };
  switch (variant % 3) {
    case 0: { // gothic mausoleum behind iron railings
      fenceRect(b, -8, -8, 16, 16, IRON, IRON, 2);
      const r = block(b, -4, 0, -5, 8, 7, 9, STONE2);
      door(b, r, DARK, 2, 4, 0, 0, 1);
      panes(b, r, 4, 1, 3, 0x7ab0e0, { h: 2, gap: 3 });
      gable(b, -4, 7, -5, 8, 9, SLATE, { ridgeX: false, rise: 1, tint: 0.5 });
      for (const [x, z] of [[-5, -6], [4, -6], [-5, 3], [4, 3]]) { b.box(x, 0, z, 1, 9, 1, STONE); b.box(x, 9, z, 1, 1, 1, IRON); }
      break;
    }
    case 1: { // cemetery
      fenceRect(b, -8, -8, 16, 16, IRON, IRON, 1);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) stone(-6 + i * 5, -6 + j * 4, 3 + ((i + j) % 2));
      tree(b, 4, 4, 0, 0x3c6c3c);
      b.box(-6, 0, 5, 1, 5, 1, IRON); b.box(-1, 0, 5, 1, 5, 1, IRON); b.box(-6, 5, 5, 6, 1, 1, IRON);
      break;
    }
    default: { // war cenotaph with a wreath and flags
      steppedPyramid(b, 0, 0, 0, 12, 12, 2, 1, 2, STONE2);
      const p = block(b, -2, 2, -2, 4, 11, 4, STONE);
      hoop(b, 0, 6, 2, 2, 1, 0x3c7c34);
      onFace(b, p, 'px', 1, 4, 2, 6, STONE2);
      hip(b, -2, 13, -2, 4, 4, STONE2, {});
      flag(b, -6, 0, 5, 9, 0xffffff, 3, 3, IRON);
      flag(b, 3, 0, -6, 9, 0xffffff, 3, 3, IRON);
      break;
    }
  }
};

const tower: Gen = (b, { level }) => {
  if (level === 0) { // signal tower
    brickBlock(b, -3, -3, 6, 6, 9);
    b.box(-4, 9, -4, 8, 1, 8, STONE);
    b.box(-2, 10, -2, 4, 2, 4, GLASS);
    hip(b, -3, 12, -3, 6, 6, SLATE, { tint: 0.8 });
    flag(b, 0, 14, 0, 5, 0xffffff, 3, 2, IRON);
  } else if (level === 1) { // water tower
    lattice(b, 0, 0, 0, 5, 10, IRON, IRON, false);
    b.box(-1, 0, -1, 2, 11, 2, SOOT);
    disc(b, 0, 10, 0, 6, 1, IRON);
    disc(b, 0, 11, 0, 5, 6, BRICK3);
    disc(b, 0, 13, 0, 5, 1, IRON);
    disc(b, 0, 16, 0, 5, 1, 0xffffff, 1);
    cone(b, 0, 17, 0, 5, 4, SLATE, ROOF_T);
    b.box(0, 21, 0, 1, 2, 1, IRON);
  } else if (level === 2) { // clock tower
    brickBlock(b, -3, -3, 6, 6, 17, BRICK2);
    const c = block(b, -4, 17, -4, 8, 6, 8, STONE);
    for (const side of ['pz', 'px', 'nz', 'nx'] as const) { onFace(b, c, side, 2, 18, 4, 4, 0xf6f2e2); onFace(b, c, side, 3.75, 19.5, 0.5, 2, DARK, 0, 1); }
    hip(b, -4, 23, -4, 8, 8, SLATE, { rise: 2, tint: 0.9 });
    b.box(0, 31, 0, 1, 3, 1, GOLD);
  } else { // iron signal mast
    const h = brickBlock(b, -8, -8, 6, 5, 4);
    slateGable(b, h, 4, true);
    lattice(b, 1, 0, 1, 5, 20, IRON);
    b.box(-2, 10, -2, 7, 1, 7, 0xffffff, 0.9);
    b.box(-1, 20, -1, 5, 1, 5, 0xffffff, 0.9);
    lattice(b, 1, 21, 1, 2, 8, IRON);
    b.box(1, 29, 1, 1, 4, 1, IRON);
    b.box(1, 33, 1, 1, 1, 1, 0xff4030);
    b.box(-3, 27, 1, 9, 1, 1, IRON);
  }
};

const holy_site: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xa89e8c);
  if (level === 0) {
    fenceRect(b, -7, -7, 14, 14, IRON, IRON, 2);
    steppedPyramid(b, 0, 0, 0, 8, 8, 3, 1, 1, STONE2, STONE);
    b.box(-1, 3, -1, 2, 8, 2, STONE);
    b.box(-2, 11, -2, 4, 1, 4, GOLD);
    b.box(-1, 12, -1, 2, 2, 2, LIT);
    for (const x of [-5, 4]) { b.box(x, 0, 0, 1, 10, 1, IRON); b.box(x, 4, 1, 1, 6, 3, 0xffffff, 1); }
    return;
  }
  b.box(-8, 0, -8, 16, 1, 16, STONE2);
  b.oy = 1;
  church(b, Math.min(3, level));
  b.oy = 0;
  for (const x of [-8, 7]) gasLamp(b, x, 7, 1);
  if (level >= 2) { gasLamp(b, -8, -8, 1); gasLamp(b, 7, -8, 1); }
};

const ruin: Gen = (b, { variant }) => {
  const rubble = (x: number, z: number, y = 0): void => { b.box(x, y, z, 1 + ((x + z) & 1), 1, 1 + ((x * z) & 1), BRICK3); };
  paint(b, -7, -7, 14, 14, 0x4a423c);
  switch (variant % 3) {
    case 0: { // gutted terrace
      for (const [x, z, w, d, h] of [[-7, -6, 3, 1, 9], [-4, -6, 3, 1, 5], [-1, -6, 4, 1, 8], [-7, -5, 1, 4, 6], [-7, -1, 1, 4, 3], [5, -6, 1, 5, 4]]) {
        const r = block(b, x, 0, z, w, h, d, BRICK2);
        if (h > 4) panes(b, r, 2, Math.floor((h - 2) / 3), 3, DARK, { gap: 3 });
      }
      b.box(-2, 0, 0, 6, 2, 2, BRICK); b.box(3, 0, 2, 3, 1, 2, SOOT);
      rubble(-4, 2); rubble(1, 4); rubble(-6, 5); rubble(4, -2); rubble(-1, -3);
      break;
    }
    case 1: { // burnt-out works with bare girders
      block(b, -7, 0, -6, 12, 3, 1, BRICK2);
      b.box(-7, 0, -5, 1, 4, 9, SOOT);
      for (const x of [-5, -1, 3]) { b.box(x, 0, 3, 1, 7, 1, IRON); b.box(x, 0, -3, 1, 9, 1, IRON); }
      b.box(-5, 8, -3, 9, 1, 1, IRON); b.box(-5, 6, 3, 5, 1, 1, IRON); b.box(-1, 6, -2, 1, 1, 4, 0x6c4a3a);
      stack(b, 4, 0, -7, 3, 11, BRICK2, SOOT, SOOT);
      paint(b, -4, -4, 7, 6, 0x1c1814, 0.04);
      rubble(1, 1); rubble(-4, 5); rubble(5, 3);
      break;
    }
    default: { // fallen chimney
      b.box(-6, 0, -6, 4, 6, 4, BRICK);
      b.box(-5, 6, -5, 2, 2, 2, BRICK2);
      for (let i = 0; i < 4; i++) { b.box(-1 + i * 2, 0, -4 + i * 3, 3, 3 - (i % 2), 2, i % 2 ? BRICK2 : BRICK); }
      steppedPyramid(b, 4, 0, -4, 6, 6, 3, 1, 1, BRICK3, BRICK2);
      b.box(-6, 0, 3, 1, 5, 1, IRON); b.box(-6, 4, 3, 5, 1, 1, IRON);
      rubble(1, -6); rubble(-3, 6); rubble(5, 2);
      break;
    }
  }
};

const banner: Gen = (b, { variant }) => {
  b.box(-2, 0, -2, 4, 2, 4, STONE2);
  b.box(0, 2, 0, 1, 17, 1, IRON);
  b.box(0, 19, 0, 1, 1, 1, GOLD);
  if (variant % 2 === 0) {
    b.box(1, 12, 0, 6, 6, 1, 0xffffff, 1);
    b.decal('pz', 1, 3, 14, 2, 2, GOLD); b.decal('nz', 0, 3, 14, 2, 2, GOLD);
  } else {
    b.box(1, 13, 0, 5, 5, 1, 0xffffff, 1);
    b.box(1, 11, 0, 3, 2, 1, 0xffffff, 0.85);
    b.decal('pz', 1, 1, 15, 5, 1, 0xf4ecd8); b.decal('nz', 0, 1, 15, 5, 1, 0xf4ecd8);
  }
  b.box(-1, 7, 0, 1, 1, 1, IRON); b.box(-2, 7, 0, 1, 2, 1, LIT);
};

export const INDUSTRIAL: EraSet = {
  house, farm, pasture, lumber_camp, mine, dock, market, workshop, granary, shrine, temple, palace,
  fort, barracks, library, monument, tomb, tower, holy_site, ruin, banner,
};

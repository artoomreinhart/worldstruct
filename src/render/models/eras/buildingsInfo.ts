// Tech age 3, Information: blue curtain-wall glass in white frames, tilted solar arrays, green roofs,
// data halls with cooling fans and status LEDs, wind turbines and a container terminal.
// Ownership shows on crown bands, vertical light fins, canopies and screens.
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { cone, disc, dome, flag, person, steppedPyramid } from '../shapes';
import { cow, horse, sheep } from '../animals';
import {
  CROPS, DARK, FLEECE, GOLD, LEAF, LEAF2, SKIN, WATER, block, car, container, field, fins, hoop, mast, onFace,
  paint, profile, ribbon, ribbons, ring, solar, tree, waterPatch, type EraSet, type Rect,
} from './buildingsKit';

const GLASS = 0x4a9ad6, GLASS2 = 0x2e6a9c, TEAL = 0x3a9aa6, SHINE = 0xb4e6fa, WHITE = 0xf2f6f8, FRAME = 0xccd6de;
const GREY = 0x8c96a2, DARKG = 0x2e3844, PAVE = 0xb4bcc2, ROAD = 0x3c424c, LED = 0x40f0a8, BLUE = 0x48c8ff;
const WOOD = 0xb8845a, GRASS = 0x5eb04a, GREEN = 0x4ca040;

const pave = (b: VoxelBuilder): void => paint(b, -8, -8, 16, 16, PAVE);

/** Curtain-wall volume: glass with white floor plates, thin mullions and a diagonal glint. */
function curtain(
  b: VoxelBuilder, x: number, y: number, z: number, w: number, h: number, d: number,
  glass = GLASS, step = 3, mull = true,
): Rect {
  const r = block(b, x, y, z, w, h, d, glass);
  ribbons(b, r, y + step - 0.5, Math.floor(h / step), step, 0.45, FRAME, 0, 0, 1);
  if (mull) fins(b, r, y, h, GLASS2, 3, 0, 0, 0.35);
  const n = Math.min(w - 2, Math.floor(Math.max(0, h - 3) / 1.6) + 1, 6);
  for (let i = 0; i < n; i++) onFace(b, r, 'pz', 1 + i, y + h - 3 - i * 1.6, 1.2, 1.6, SHINE, 0, 2);
  return r;
}

/** White roof plate with a tinted edge. */
function crown(b: VoxelBuilder, x: number, y: number, z: number, w: number, d: number, tint = 0.9): void {
  b.box(x, y, z, w, 1, d, 0xffffff, tint);
  paint(b, x + 1, z + 1, w - 2, d - 2, WHITE, y + 1);
}

function greenRoof(b: VoxelBuilder, x: number, y: number, z: number, w: number, d: number): void {
  b.box(x, y, z, w, 1, d, WHITE);
  paint(b, x + 0.5, z + 0.5, w - 1, d - 1, GRASS, y + 1);
  if (w >= 4 && d >= 4) b.box(x + 1, y + 1, z + 1, 2, 2, 2, GREEN);
  if (w >= 6) b.box(x + w - 3, y + 1, z + d - 3, 2, 1, 2, LEAF2);
}

function drone(b: VoxelBuilder, x: number, y: number, z: number): void {
  b.box(x, y, z, 2, 1, 2, WHITE);
  for (const [dx, dz] of [[-1, -1], [2, -1], [-1, 2], [2, 2]]) b.box(x + dx, y + 1, z + dz, 1, 1, 1, DARKG);
  b.decal('pz', z + 2, x, y, 1, 1, LED);
}

const house: Gen = (b, { level, variant }) => {
  const v = variant % 2;
  if (level === 0) {
    paint(b, -8, -8, 16, 16, GRASS);
    if (v === 0) {
      const r = block(b, -6, 0, -5, 10, 4, 8, WHITE);
      onFace(b, r, 'pz', 1, 0, 5, 3, GLASS); onFace(b, r, 'px', 1, 1, 6, 2, GLASS);
      onFace(b, r, 'pz', 7, 0, 2, 3, 0xffffff, 1);
      b.box(-7, 4, -6, 12, 1, 10, FRAME);
      solar(b, -6, 5, -5, 10, 4);
      paint(b, 4, 0, 4, 8, PAVE, 0.05);
      car(b, 3, 4, WHITE);
      tree(b, -8, 4);
    } else {
      const a = block(b, -6, 0, -6, 8, 4, 8, WOOD);
      fins(b, a, 0, 4, 0x946a46, 2, 0, 0);
      onFace(b, a, 'pz', 2, 0, 3, 3, GLASS, 0, 2);
      const c = block(b, -4, 4, -4, 11, 4, 7, WHITE);
      onFace(b, c, 'pz', 1, 5, 8, 2, GLASS); onFace(b, c, 'px', 1, 5, 5, 2, GLASS);
      onFace(b, c, 'pz', 9, 4, 1.5, 4, 0xffffff, 1);
      solar(b, -3, 8, -4, 8, 3);
      b.box(6, 0, 1, 1, 4, 1, GREY);
      tree(b, 4, 4); paint(b, -8, 5, 10, 2, PAVE, 0.05);
    }
    return;
  }
  if (level === 1) {
    pave(b);
    if (v === 0) {
      // townhouse row with stepped heights
      const cols: [number, number, number][] = [[-8, 8, WHITE], [-3, 11, DARKG], [2, 9, WOOD]];
      cols.forEach(([x, h, col], i) => {
        const r = block(b, x, 0, -6, 5, h, 10, col);
        onFace(b, r, 'pz', 1, 0, 2, 3, 0xffffff, 1);
        onFace(b, r, 'pz', 1, 4, 3, h - 5, GLASS);
        if (i === 0) onFace(b, r, 'nx', 2, 2, 6, h - 4, GLASS);
        if (i === 2) onFace(b, r, 'px', 2, 2, 6, h - 4, GLASS);
        b.box(x, h, -6, 5, 1, 10, FRAME);
        if (i !== 1) solar(b, x, h + 1, -4, 5, 3);
        else greenRoof(b, x, h + 1, -6, 5, 10);
      });
      tree(b, -2, 5);
    } else {
      curtain(b, -6, 0, -6, 12, 11, 9, TEAL, 3);
      b.box(-7, 3, -7, 14, 1, 11, WHITE); b.box(-7, 7, -7, 14, 1, 11, WHITE);
      b.box(-6, 11, -6, 12, 1, 9, 0xffffff, 0.9);
      greenRoof(b, -6, 12, -6, 6, 9);
      solar(b, 1, 12, -5, 5, 3);
      tree(b, -8, 4); tree(b, 4, 4);
    }
    return;
  }
  if (level === 2) {
    pave(b);
    if (v === 0) {
      curtain(b, -7, 0, -6, 13, 21, 9, GLASS, 3);
      b.box(6, 0, -3, 1, 23, 3, 0xffffff, 1);
      b.box(-7, 21, -6, 13, 1, 9, WHITE);
      greenRoof(b, -7, 22, -6, 7, 9);
      solar(b, 1, 22, -5, 5, 3);
      b.box(-8, 0, 3, 10, 1, 3, WHITE); b.box(-8, 3, 3, 10, 1, 3, 0xffffff, 0.85);
      tree(b, 4, 4);
    } else {
      // planted terraces stepping back
      const tiers: [number, number, number, number][] = [[-7, -7, 14, 13], [-6, -7, 11, 10], [-5, -7, 8, 7]];
      let y = 0;
      tiers.forEach(([x, z, w, d]) => {
        curtain(b, x, y, z, w, 6, d, GLASS, 3, false);
        y += 6;
        b.box(x, y, z, w, 1, d, WHITE);
        paint(b, x, z, w, d, GRASS, y + 1);
        b.box(x, y + 1, z + d - 2, w - 2, 1, 2, GREEN);
        b.box(x + w - 2, y + 1, z + 1, 2, 1, d - 3, LEAF);
        y += 1;
      });
      curtain(b, -4, y, -6, 5, 3, 4, TEAL, 3, false);
      crown(b, -4, y + 3, -6, 5, 4);
    }
    return;
  }
  pave(b);
  if (v === 0) {
    // tapering skyscraper with a lit spine and spire
    block(b, -7, 0, -7, 14, 2, 13, WHITE);
    curtain(b, -6, 2, -6, 11, 12, 11, GLASS);
    b.box(-6, 14, -6, 11, 1, 11, WHITE);
    curtain(b, -5, 15, -5, 9, 10, 9, GLASS);
    b.box(-5, 25, -5, 9, 1, 9, WHITE);
    curtain(b, -4, 26, -4, 7, 5, 7, TEAL, 3, false);
    crown(b, -4, 31, -4, 7, 7, 1);
    b.box(-1, 32, -1, 2, 1, 2, WHITE);
    mast(b, -1, 33, -1, 1, WHITE, 0xff4040);
    b.box(-1, 2, 5, 1, 12, 1, 0xffffff, 1);
    b.box(-1, 15, 4, 1, 10, 1, 0xffffff, 1);
    tree(b, 5, 5);
  } else {
    // twin towers joined by a sky bridge
    const podium = block(b, -8, 0, -7, 16, 3, 13, WHITE);
    ribbon(b, podium, 0, 2, GLASS, 0, 1);
    curtain(b, -7, 3, -5, 5, 28, 9, GLASS, 3, false);
    curtain(b, 2, 3, -5, 5, 23, 9, TEAL, 3, false);
    crown(b, -7, 31, -5, 5, 9, 1);
    crown(b, 2, 26, -5, 5, 9, 1);
    b.box(-7, 32, -3, 1, 2, 5, FRAME);
    solar(b, 2, 27, -4, 5, 3);
    b.box(-2, 18, -3, 4, 3, 4, SHINE);
    b.box(-2, 17, -3, 4, 1, 4, WHITE); b.box(-2, 21, -3, 4, 1, 4, WHITE);
    mast(b, -5, 32, 0, 2, WHITE);
    paint(b, -6, -4, 10, 8, GRASS, 3.05);
    tree(b, -1, 3, 3);
  }
};

/** White-ribbed greenhouse tunnel running along z. */
function tunnel(b: VoxelBuilder, x: number, z: number, d: number): void {
  b.box(x, 0, z, 5, 2, d, 0xcdeee4);
  b.box(x + 1, 2, z, 3, 1, d, 0xdcf6ee);
  for (let u = z; u < z + d; u += 3) paint(b, x + 1, u, 3, 0.6, WHITE, 3);
  const r: Rect = { x, z, w: 5, d };
  for (let u = 1; u < d - 1; u += 3) onFace(b, r, 'px', u, 0, 1.5, 1.5, GREEN);
  onFace(b, r, 'pz', 1, 0, 3, 2, DARKG);
}

const farm: Gen = (b, { level, variant }) => {
  const [c1, c2] = CROPS[variant % 3];
  field(b, -8, -8, 10, 16, c1, c2);
  paint(b, 2, -8, 6, 16, PAVE, 0.03);
  tunnel(b, 3, -1, 8);
  solar(b, 2, 1, -7, 6, 2);
  b.box(2, 0, -7, 1, 1, 3, GREY); b.box(7, 0, -7, 1, 1, 3, GREY);
  if (level >= 1) drone(b, -4, 6, -2);
  if (level >= 2) {
    // driverless sprayer with wide booms
    b.box(-5, 0, 2, 4, 1, 1, DARKG); b.box(-5, 0, 5, 4, 1, 1, DARKG);
    b.box(-5, 1, 2, 4, 2, 4, WHITE);
    b.box(-4, 3, 3, 2, 1, 2, 0xffffff, 0.8);
    b.box(-6, 2, -1, 1, 1, 9, GREY);
  }
  if (level >= 3 && variant % 3 !== 0) {
    // most big farms stay low, so farmland never reads as another block of towers
    tunnel(b, -3, -8, 7);
    drone(b, 4, 6, 2);
  } else if (level >= 3) {
    // vertical farm: glass floors full of greens
    const r = block(b, 2, 0, -8, 6, 16, 6, 0xbce8dc);
    ribbons(b, r, 1, 5, 3, 1.4, GREEN, 0.5);
    ribbons(b, r, 3, 5, 3, 0.4, WHITE);
    solar(b, 2, 16, -7, 6, 2);
  }
};

const pasture: Gen = (b, { level, variant }) => {
  paint(b, -8, -8, 16, 16, 0x74bc50);
  for (let u = -8; u < 8; u += 5) { for (const [x, z] of [[u, -8], [Math.min(7, u + 2), 7], [-8, Math.min(7, u + 2)], [7, u]]) b.box(x, 0, z, 1, 2, 1, WHITE); }
  paint(b, -8, -8, 16, 0.4, WHITE, 1.6); paint(b, -8, 7.6, 16, 0.4, WHITE, 1.6);
  paint(b, -8, -8, 0.4, 16, WHITE, 1.6); paint(b, 7.6, -8, 0.4, 16, WHITE, 1.6);
  const v = variant % 3;
  const spots: [number, number][] = [[-6, -4], [-2, 0], [-6, 3]];
  if (level >= 1) spots.push([0, 3]);
  spots.forEach(([x, z], i) => {
    if (v === 0) sheep(b, x, z, 0, FLEECE[i % 3]);
    else if (v === 1) cow(b, x, z, 0, 0x2a2624, 0xf4f0e8);
    else horse(b, x, z, 0, i % 2 ? 0x8a5a3a : 0xd8d0c4);
  });
  const r = block(b, 0, 0, -7, 7, 4, 6, WHITE);
  onFace(b, r, 'pz', 1, 0, 5, 3, DARKG);
  onFace(b, r, 'px', 1, 2, 4, 1, 0xffffff, 1);
  solar(b, 0, 4, -7, 7, 3);
  b.box(-7, 0, -7, 1, 7, 1, GREY); b.box(-8, 7, -7, 3, 1, 1, 0xffffff, 1); b.box(-7, 8, -7, 1, 1, 1, LED);
  if (level >= 2) { b.box(3, 0, 0, 3, 1, 2, DARKG); b.box(3, 1, 0, 3, 2, 2, WHITE); b.decal('pz', 2, 4, 1, 1, 1, BLUE); }
  if (level >= 3) drone(b, -3, 8, -4);
};

const lumber_camp: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xa89470);
  // replanted rows of young trees
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const x = -7 + i * 3, z = -7 + j * 4; b.box(x + 1, 0, z + 1, 1, 1, 1, 0x6b4426); b.box(x, 1, z, 2, 2, 2, j ? LEAF2 : LEAF); }
  const r = block(b, 2, 0, -8, 6, 4, 7, WOOD);
  fins(b, r, 0, 4, 0x946a46, 2, 0, 0);
  onFace(b, r, 'pz', 1, 0, 4, 3, DARKG, 0, 2);
  solar(b, 2, 4, -7, 6, 3);
  for (let i = 0; i < 3; i++) b.box(-8, i === 2 ? 2 : 0, 2 + i * 2 - (i === 2 ? 3 : 0), 7, 2, 2, i % 2 ? 0x93633a : 0x84552d);
  for (let i = 0; i < 2; i++) b.decal('px', -1, 2 + i * 2, 0, 2, 2, 0xd8ae72);
  // harvester
  b.box(1, 0, 2, 6, 2, 1, 0x1c1c22); b.box(1, 0, 5, 6, 2, 1, 0x1c1c22);
  b.box(1, 1, 3, 6, 2, 2, 0x2c8c5c);
  b.box(2, 3, 2, 3, 3, 4, 0x8cd0e8); b.box(2, 6, 2, 3, 1, 4, 0x2c8c5c);
  b.box(6, 3, 3, 1, 4, 1, 0x2c8c5c); b.box(6, 7, 3, 2, 1, 1, 0x2c8c5c); b.box(7, 4, 3, 1, 3, 1, DARKG);
  if (level >= 1) { for (let i = 0; i < 4; i++) b.box(-6 + i * 2, 0, -1, 1, 1 + (i % 2), 3, 0xdcb880); }
  if (level >= 2) drone(b, -3, 9, -4);
  if (level >= 3) { b.box(-8, 0, 6, 6, 2, 2, 0x93633a); b.box(-8, 2, 6, 5, 1, 2, 0x84552d); mast(b, 7, 4, -2, 8, FRAME, LED); }
};

function haulTruck(b: VoxelBuilder, x: number, z: number, y = 0): void {
  for (const u of [0, 4]) { b.box(x + u, y, z - 1, 2, 2, 1, 0x1c1c22); b.box(x + u, y, z + 3, 2, 2, 1, 0x1c1c22); }
  b.box(x, y + 1, z, 7, 1, 3, DARKG);
  b.box(x, y + 2, z - 1, 5, 2, 5, WHITE);
  b.box(x + 1, y + 4, z, 3, 1, 3, 0x6c5844);
  b.box(x + 5, y + 2, z, 2, 2, 3, WHITE);
  b.decal('px', x + 7, z, y + 3, 3, 0.6, BLUE);
}

const mine: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x8c847a);
  b.box(-8, 0, -8, 16, 5, 2, 0xaaa296); b.box(-8, 0, -6, 2, 4, 8, 0xaaa296);
  b.box(-6, 0, -6, 12, 3, 2, 0x968e82); b.box(-6, 0, -4, 2, 2, 7, 0x968e82);
  b.box(-4, 0, -4, 9, 1, 2, 0x827a70);
  paint(b, -3, -1, 8, 6, 0x4c443c, 0.05);
  haulTruck(b, -4, 3);
  if (level >= 2) haulTruck(b, -3, -1);
  const ops = block(b, 4, 0, -2, 4, 4, 7, WHITE);
  ribbon(b, ops, 2, 1.2, GLASS);
  b.box(4, 4, -2, 4, 1, 7, 0xffffff, 0.8);
  solar(b, 4, 5, -1, 4, 3);
  mast(b, 7, 5, -2, 5, FRAME, LED);
  // covered conveyor up to a silo
  disc(b, -5, 5, -5, 3, 4 + level * 2, FRAME);
  disc(b, -5, 7, -5, 3, 1, 0xffffff, 1);
  for (let i = 0; i < 4; i++) b.box(2 - i * 2, 3 + i, -6, 2, 1, 2, GREY);
  if (level >= 1) steppedPyramid(b, 5, 0, 6, 4, 3, 2, 1, 1, 0x5c5048);
  if (level >= 3) { disc(b, 4, 3, -6, 2, 8, WHITE); disc(b, 4, 9, -6, 2, 1, GLASS); mast(b, 4, 11, -6, 6, FRAME); drone(b, -2, 11, 0); }
};

const dock: Gen = (b, { level }) => {
  waterPatch(b, 2, -8, 6, 16);
  b.box(-8, 0, -8, 10, 2, 16, PAVE);
  paint(b, 1, -8, 0.6, 16, 0xf0cc30, 2.05);
  const cols = [0xd0483a, 0x2e78c0, 0x38a060, 0xe08a28, 0xdce4ea, 0x8858a8];
  b.oy = 2;
  const rows = [-8, -5, -2, 2, 5];
  for (let i = 0; i < Math.min(5, 3 + level); i++) {
    const h = 1 + ((i * 2 + level) % Math.min(3, 1 + level));
    for (let j = 0; j <= h && j < 3; j++) container(b, -8, j * 2, rows[i], cols[(i * 2 + j) % 6], 5, 2, (i + j) % 5 === 0 ? 1 : 0);
  }
  b.oy = 0;
  // ship-to-shore crane
  const h = 12 + level * 2;
  for (const z of [-4, 2]) { b.box(-2, 2, z, 1, h, 1, 0x2c64c0); b.box(1, 2, z, 1, h, 1, 0x2c64c0); b.box(-2, h - 3, z, 4, 1, 1, 0x2c64c0); }
  b.box(-1, h + 2, -3, 2, 1, 6, 0x2c64c0);
  b.box(-4, h + 2, -2, 12, 1, 2, 0x3a78d4);
  b.box(-2, h + 3, -2, 3, 2, 2, WHITE);
  b.box(5, h - 3, -1, 1, 5, 1, DARKG);
  container(b, 3, h - 5, -2, cols[0], 5, 3);
  // moored feeder ship
  b.box(4, 0, 3, 4, 2, 5, DARKG); b.box(4, 2, 4, 4, 2, 3, cols[1]);
  if (level >= 2) { mast(b, -2, 2, 6, 11, FRAME, 0xfff6c8); container(b, 4, 4, 4, cols[3], 4, 3); }
};

const market: Gen = (b, { level }) => {
  pave(b);
  const w = [10, 13, 14, 16][level], d = [7, 8, 9, 10][level];
  const x = -Math.floor(w / 2), z = -8;
  curtain(b, x, 0, z, w, 4, d, TEAL, 4);
  door(b, x, z, w, d);
  // rolling white roof in three waves
  const bw = Math.floor(w / 3);
  for (let i = 0; i < 3; i++) {
    const ww = i === 2 ? w - 2 * bw : bw;
    const lift = i === 1 ? 2 : 0;
    b.box(x + i * bw, 4 + lift, z, ww, 1, d + 1, WHITE);
    b.box(x + i * bw + 1, 5 + lift, z, Math.max(1, ww - 2), 1, d, WHITE);
  }
  b.box(x + bw, 4, z, w - 2 * bw, 2, d, SHINE);
  b.box(x, 3, z + d, w, 1, 2, 0xffffff, 1);
  if (level >= 1) {
    // digital billboard
    b.box(4, 0, 5, 1, 6, 1, GREY);
    const s = block(b, 1, 6, 5, 7, 5, 1, DARKG);
    onFace(b, s, 'pz', 0.5, 6.5, 6, 4, 0xffffff, 1);
    onFace(b, s, 'pz', 1.5, 8.5, 4, 1, WHITE, 0, 1); onFace(b, s, 'pz', 1.5, 7.2, 2.5, 0.8, 0xffe060, 0, 1);
  }
  if (level >= 2) { curtain(b, -6, 6, -7, 8, 6, 5, GLASS, 3, false); crown(b, -6, 12, -7, 8, 5); }
  if (level >= 3) { disc(b, 4, 7, -4, 3, 1, WHITE); dome(b, 4, 8, -4, 3, SHINE); }
  tree(b, -8, 4); car(b, -5, 5, WHITE);
  if (level >= 2) { car(b, -3, 2 + 1, 0xd0483a); }
  for (let i = 0; i < 3; i++) person(b, -1 + i * 3 - 3, d - 7 + (i % 2) * 2, { body: [0xe06848, 0x48a0d8, 0xe8c848][i], head: SKIN, legs: 1 });
};

function door(b: VoxelBuilder, x: number, z: number, w: number, d: number): void {
  onFace(b, { x, z, w, d }, 'pz', Math.floor(w / 2) - 2, 0, 4, 3, DARKG, 0, 3);
}

function fan(b: VoxelBuilder, x: number, y: number, z: number): void {
  b.box(x, y, z, 3, 1, 3, FRAME);
  paint(b, x + 0.5, z + 0.5, 2, 2, DARKG, y + 1);
}

/** White hall with a logo band, loading doors and rooftop solar. */
function fabHall(b: VoxelBuilder, x: number, z: number, w: number, d: number, h: number): void {
  const r = block(b, x, 0, z, w, h, d, WHITE);
  ribbon(b, r, h - 2, 1, 0xffffff, 1);
  for (let u = 1; u + 2 < w; u += 4) onFace(b, r, 'pz', u, 0, 2.5, 3, DARKG);
  onFace(b, r, 'px', 1, 1, d - 2, 1, GLASS);
  const rows = Math.max(1, Math.floor(d / 5));
  for (let i = 0; i < rows; i++) solar(b, x + 1, h, z + 1 + i * 4, w - 2, 2);
}

const workshop: Gen = (b, { level }) => {
  pave(b);
  fabHall(b, -8, -4, level >= 1 ? 12 : 10, 9, 5 + (level >= 2 ? 1 : 0));
  curtain(b, -8, 0, -8, 7, 7 + level * 2, 4, GLASS, 3, false);
  crown(b, -8, 7 + level * 2, -8, 7, 4);
  for (let i = 0; i < Math.min(3, 1 + level); i++) { disc(b, 5, 0, -6 + i * 4, 2, 5 + ((i + level) % 3), FRAME); disc(b, 5, 3, -6 + i * 4, 2, 1, 0xffffff, 0.8); }
  lorryE(b, -3, 6, 7);
  if (level >= 2) { fan(b, 0, 0, -8); b.box(1, 1, -7, 1, 6, 1, GREY); fan(b, 0, 7, -8); }
  if (level >= 3) { mast(b, -8, 14, -8, 5, FRAME, LED); curtain(b, 0, 0, -8, 3, 11, 3, TEAL, 3, false); }
};

/** Electric truck facing +x. */
function lorryE(b: VoxelBuilder, x: number, z: number, len: number): void {
  b.box(x, 0, z, 1, 1, 2, 0x1c1c22); b.box(x + len - 2, 0, z, 1, 1, 2, 0x1c1c22);
  b.box(x, 1, z, len - 2, 3, 2, WHITE);
  b.decal('pz', z + 2, x + 1, 2, len - 4, 1, 0xffffff, 1);
  b.box(x + len - 2, 1, z, 2, 2, 2, 0x8cd0e8);
}

const granary: Gen = (b, { level }) => {
  pave(b);
  const n = 2 + Math.min(level, 2);
  const spots: [number, number][] = [[-4, -4], [4, -4], [-4, 3], [3, 3]];
  for (let i = 0; i < n; i++) {
    const [x, z] = spots[i];
    const h = 8 + level * 2 - (i % 2) * 2;
    disc(b, x, 0, z, 3, h, 0xd4dee6);
    for (let y = 3; y < h - 1; y += 3) disc(b, x, y, z, 3, 1, 0xaab6c0);
    disc(b, x, h - 1, z, 3, 1, 0xffffff, 0.85);
    dome(b, x, h, z, 3, WHITE);
    b.decal('pz', z + 3, x - 0.5, 1, 1, 1, LED);
  }
  const c = block(b, -2, 0, -2, 4, 4, 4, DARKG);
  ribbon(b, c, 2, 1, BLUE, 0, 1);
  if (level >= 2) { b.box(-1, 4, -1, 2, 10, 2, FRAME); b.box(-4, 13, -1, 8, 1, 1, FRAME); }
  if (level >= 3) { b.box(-1, 14, -1, 2, 5, 2, GREY); b.box(-2, 19, -2, 4, 2, 4, WHITE); mast(b, 0, 21, 0, 3, FRAME, LED); }
};

const shrine: Gen = (b, { level }) => {
  b.box(-7, 0, -7, 14, 1, 14, WHITE);
  paint(b, -6, 2, 12, 4, WATER, 1.05);
  b.box(-1, 1, 2, 2, 0.6, 4, WHITE);
  paint(b, -1, 2, 2, 4, PAVE, 1.1);
  b.oy = 1;
  const r = block(b, -4, 0, -6, 8, 5, 7, 0x9cd8ec);
  fins(b, r, 0, 5, WHITE, 2.5, 0, 0, 0.5);
  b.box(-6, 5, -7, 12, 1, 10, WHITE);
  b.box(-6, 6, -7, 12, 1, 10, 0xffffff, 1);
  for (const x of [-6, 5]) b.box(x, 0, 2, 1, 5, 1, FRAME);
  b.box(-2, 7, -5, 4, 1, 4, WHITE);
  const h = 5 + level * 2;
  b.box(-1, 8, -4, 2, h, 2, SHINE);
  b.box(-2, 8 + Math.floor(h / 2), -5, 4, 1, 4, 0xffffff, 0.9);
  b.box(-1, 8 + h, -4, 2, 1, 2, GOLD);
  b.oy = 0;
  if (level >= 1) { tree(b, -8, 5, 0); tree(b, 5, 5, 0); }
  if (level >= 2) { flag(b, -7, 1, -7, 11, 0xffffff, 2, 5, WHITE); }
  if (level >= 3) { flag(b, 5, 1, -7, 11, 0xffffff, 2, 5, WHITE); }
};

/** Two curving white fins that sweep up to meet over a glass nave. */
function sails(b: VoxelBuilder, level: number): void {
  const h = 14 + level * 4;
  const nave = block(b, -3, 0, -5, 6, 6 + level, 10, 0x9cd8ec);
  fins(b, nave, 0, 6 + level, WHITE, 2.5, 0, 0, 0.5);
  onFace(b, nave, 'pz', 2, 0, 2, 4, DARKG, 0, 2);
  const steps = 7;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const x = Math.round(7 - 6 * Math.pow(t, 1.7));
    const y0 = Math.round((i * h) / steps), y1 = Math.round(((i + 1) * h) / steps);
    const d = Math.max(2, Math.round(12 - 9 * t));
    const z = -Math.round(d / 2);
    for (const side of [-1, 1]) {
      const bx = side < 0 ? -x - 1 : x - 1;
      b.box(bx, y0, z, 2, y1 - y0 + 1, d, WHITE);
      b.box(bx, y0, z + d, 2, y1 - y0 + 1, 1, 0xffffff, 1);
    }
  }
  b.box(-1, 6 + level, -1, 2, h - 8 - level, 2, 0xfff2b8);
  b.box(-1, h + 1, -1, 2, 3, 2, GOLD);
}

const temple: Gen = (b, { level }) => {
  pave(b);
  paint(b, -3, 6, 6, 2, WATER, 0.05);
  sails(b, level);
  if (level >= 2) { for (const x of [-7, 4]) tree(b, x, 5); }
  if (level >= 3) { ring(b, 0, 12, 0, 6, 1, 0xffffff, 1, 1); }
};

const palace: Gen = (b, { level }) => {
  pave(b);
  if (level === 0) {
    curtain(b, -6, 0, -6, 12, 8, 9, GLASS, 4);
    b.box(-8, 8, -7, 15, 1, 12, WHITE);
    b.box(-8, 9, -7, 15, 1, 12, 0xffffff, 0.9);
    for (const x of [-7, 5]) b.box(x, 0, 4, 1, 8, 1, WHITE);
    flag(b, -1, 10, -2, 9, 0xffffff, 4, 3, WHITE);
    return;
  }
  const podium = block(b, -8, 0, -6, 16, 3, 10, WHITE);
  ribbon(b, podium, 0, 2, GLASS, 0, 1);
  paint(b, -7, -5, 14, 8, GRASS, 3.05);
  if (level >= 2) {
    for (const x of [-8, 4]) { curtain(b, x, 3, -4, 4, 7, 8, TEAL, 3, false); crown(b, x, 10, -4, 4, 8); }
  }
  const h = [0, 13, 18, 22][level];
  curtain(b, -3, 3, -6, 7, h, 6, GLASS, 3);
  b.box(-4, 3, -6, 1, h + 3, 2, WHITE); b.box(4, 3, -6, 1, h + 3, 2, WHITE);
  b.box(-4, 3 + h, -6, 9, 1, 6, WHITE);
  if (level >= 3) {
    ring(b, 0, h + 5, -3, 5, 1, 0xffffff, 1, 2);
    b.box(-1, h + 4, -4, 2, 4, 2, WHITE);
    mast(b, 0, h + 8, -3, 2, FRAME, 0xfff2b8);
    disc(b, 0, 3, 3, 3, 2, WHITE);
    dome(b, 0, 5, 3, 3, SHINE);
  } else {
    crown(b, -3, h + 4, -6, 7, 6, 1);
    mast(b, 0, h + 5, -3, 4, FRAME, GOLD);
    b.box(-3, 3, 0, 7, 3, 4, SHINE); b.box(-4, 6, 0, 9, 1, 5, WHITE);
  }
  for (const x of [-7, 6]) flag(b, x, 0, 5, 9, 0xffffff, 1, 5, WHITE);
  paint(b, -2, 4, 4, 4, 0xffffff, 0.05, 0.7);
};

/** White radar radome on a plinth. */
function radome(b: VoxelBuilder, cx: number, y: number, cz: number, r: number): void {
  profile(b, cx, y, cz, [r - 1, r, r, r - 1, r - 2], 1, (i) => (i % 2 ? 0xe4eaee : WHITE));
}

const fort: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x9ca48c);
  const WALL = 0x8c969c;
  for (const [x, z, w, d] of [[-8, -8, 16, 1], [-8, 7, 6, 1], [2, 7, 6, 1], [-8, -7, 1, 14], [7, -7, 1, 14]]) { const r = block(b, x, 0, z, w, 3, d, WALL); ribbon(b, r, 2, 0.6, 0xffffff, 1); }
  const h = 4 + Math.min(level, 2);
  const hq = block(b, -5, 0, -5, 8, h, 7, 0x76808a);
  ribbon(b, hq, h - 2, 1, BLUE, 0, 1);
  radome(b, -2, h, -2, 3);
  flag(b, 2, h, -5, 9, 0xffffff, 4, 3, FRAME);
  // vertical launch cells
  block(b, 1, 0, 2, 5, 2, 4, DARKG);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) paint(b, 2 + i * 2, 2.5 + j * 2, 1.2, 1.2, 0xf05038, 2.05);
  if (level >= 1) {
    b.box(-6, 0, 4, 1, 9, 1, WALL); b.box(-7, 9, 3, 3, 3, 3, DARKG); b.box(-4, 10, 4, 3, 1, 1, GREY);
    b.decal('pz', 6, -6, 10, 1, 1, 0xff4040);
  }
  if (level >= 2) { b.box(4, 0, -5, 2, 7, 2, WALL); radome(b, 5, 7, -4, 3); }
  if (level >= 3) {
    b.box(-4, h + 4, -4, 1, 1, 1, WHITE);
    // phased array wall
    for (let i = 0; i < 4; i++) b.box(4, i * 2, -1 + i, 4, 3, 1, 0x3c4854);
    drone(b, -2, 17, 3);
  }
};

const barracks: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0xa8a48c);
  const TAN = 0xc4b490, TAN2 = 0xa89874;
  for (let i = 0; i < 2; i++) {
    const x = -8 + i * 7;
    b.box(x, 0, -8, 6, 3, 9, TAN); b.box(x + 1, 3, -8, 4, 1, 9, TAN2);
    b.decal('pz', 1, x + 1, 0, 4, 2.5, DARKG);
    solar(b, x + 1, 4, -7, 4, level >= 2 ? 4 : 3);
  }
  paint(b, -2, 2, 9, 6, ROAD, 0.05);
  ringPaint(b, 0, 3);
  drone(b, 2, level >= 3 ? 7 : 1, 4);
  flag(b, -7, 0, 5, 12, 0xffffff, 5, 3, FRAME);
  for (let i = 0; i < 2 + Math.min(1, level); i++) person(b, -6 + i * 3, 2, { body: 0x6c7854, hat: 0x4c5838, head: SKIN, legs: 1 });
  if (level >= 1) { b.box(6, 0, -8, 2, 6, 3, TAN2); mast(b, 6, 6, -7, 6, FRAME); b.box(7, 10, -8, 1, 3, 3, WHITE); }
  if (level >= 3) {
    // armed drone on the apron
    b.box(-5, 0, 6, 1, 2, 1, DARKG); b.box(-6, 2, 6, 7, 1, 1, GREY); b.box(-4, 2, 3, 2, 1, 5, GREY); b.box(-6, 3, 6, 1, 2, 1, 0xffffff, 1);
  }
};

function ringPaint(b: VoxelBuilder, x: number, z: number): void {
  paint(b, x, z, 5, 0.6, WHITE, 0.1); paint(b, x, z + 3.4, 5, 0.6, WHITE, 0.1);
  paint(b, x, z + 0.6, 0.6, 2.8, WHITE, 0.1); paint(b, x + 4.4, z + 0.6, 0.6, 2.8, WHITE, 0.1);
}

/** Data hall: dark louvred box, rows of status lights, cooling fans on the roof. */
function dataHall(b: VoxelBuilder, x: number, y: number, z: number, w: number, d: number, h: number): void {
  const r = block(b, x, y, z, w, h, d, DARKG);
  ribbon(b, r, y + h - 1, 1, WHITE);
  fins(b, r, y + 1, h - 2, 0x46525e, 2, 0, 0, 0.6);
  for (let u = 1; u < w - 1; u += 2) onFace(b, r, 'pz', u, y + 1 + (u % 4 === 1 ? 1 : 0), 0.8, 0.8, u % 3 ? BLUE : LED, 0, 2);
  for (let u = 1; u < d - 1; u += 2) onFace(b, r, 'px', u, y + 2 - (u % 4 === 1 ? 1 : 0), 0.8, 0.8, u % 3 ? BLUE : LED, 0, 2);
  for (let fx = x + 1; fx + 3 <= x + w; fx += 4) for (let fz = z + 1; fz + 3 <= z + d; fz += 4) fan(b, fx, y + h, fz);
}

const library: Gen = (b, { level }) => {
  pave(b);
  dataHall(b, -8, 0, -8, 13, level >= 1 ? 9 : 7, 5);
  curtain(b, -7, 0, 3, 8, 3, 4, TEAL, 3, false);
  b.box(-8, 3, 3, 10, 1, 5, 0xffffff, 1);
  if (level >= 1) { dataHall(b, 3, 0, 2, 5, 6, 4); }
  if (level >= 2) dataHall(b, -7, 6, -7, 9, 7, 4);
  if (level >= 3) {
    // beacon core rising out of the stack
    curtain(b, -5, 11, -6, 5, 10, 5, GLASS2, 3, false);
    for (const y of [14, 18]) b.box(-6, y, -7, 7, 1, 7, 0x40e0ff);
    crown(b, -5, 21, -6, 5, 5, 1);
    mast(b, -3, 22, -4, 6, FRAME, LED);
  } else mast(b, 7, 0, -7, 8 + level * 3, FRAME, LED);
};

const monument: Gen = (b, { variant }) => {
  switch (variant % 6) {
    case 0: { // giant video wall
      b.box(-8, 0, -4, 16, 2, 8, WHITE);
      for (const x of [-6, 5]) b.box(x, 2, -1, 1, 10, 2, GREY);
      const s = block(b, -8, 10, -1, 16, 12, 2, DARKG);
      for (const side of ['pz', 'nz'] as const) {
        onFace(b, s, side, 1, 11, 14, 10, 0xffffff, 1);
        for (const [u, v, w, h, c] of [[2, 12, 3, 2, 0xffe060], [5, 14, 3, 3, WHITE], [8, 12, 2, 5, 0x60e8ff], [10, 16, 4, 3, 0xff70a0], [2, 17, 2, 3, LED], [11, 12, 3, 2, WHITE]]) onFace(b, s, side, u, v, w, h, c, 0, 1);
      }
      b.box(-8, 22, -1, 16, 1, 2, FRAME);
      for (const x of [-7, 0, 6]) mast(b, x, 23, 0, 2, FRAME, BLUE);
      break;
    }
    case 1: { // twisting glass spire
      b.box(-7, 0, -7, 14, 1, 14, WHITE);
      const off: [number, number, number, number][] = [[-5, -4, 9, 8], [-4, -5, 8, 9], [-3, -4, 8, 8], [-4, -3, 7, 7], [-4, -4, 6, 6], [-3, -4, 6, 5], [-2, -3, 5, 5], [-2, -2, 4, 4], [-2, -2, 3, 3]];
      off.forEach(([x, z, w, d], i) => {
        const r = block(b, x, 1 + i * 3, z, w, 3, d, i % 2 ? GLASS : TEAL);
        ribbon(b, r, 3 + i * 3, 0.7, i % 3 === 2 ? 0xffffff : WHITE, i % 3 === 2 ? 1 : 0);
      });
      mast(b, -1, 28, -1, 6, WHITE, GOLD);
      tree(b, 4, 4, 1);
      break;
    }
    case 2: { // radio telescope
      paint(b, -8, -8, 16, 16, 0x84ac60);
      disc(b, 0, 0, 0, 4, 3, PAVE);
      b.box(-2, 3, -2, 4, 8, 4, WHITE);
      b.box(-3, 11, -2, 6, 2, 3, GREY);
      const bowl: [number, number][] = [[4, 13], [6, 14], [7, 15], [8, 16]];
      bowl.forEach(([r, y], i) => ring(b, 0, y, 0, r, 1, i % 2 ? 0xdce4ea : WHITE, 0, i === 0 ? r : 2));
      disc(b, 0, 14, 0, 3, 1, FRAME);
      ring(b, 0, 17, 0, 8, 1, 0xffffff, 1, 1);
      b.box(0, 15, 0, 1, 9, 1, GREY); b.box(-1, 23, -1, 3, 2, 3, DARKG);
      break;
    }
    case 3: { // observation wheel
      b.box(-8, 0, -4, 16, 1, 8, WHITE);
      for (const z of [-3, 2]) for (let i = 0; i < 7; i++) { b.box(-6 + Math.floor(i * 0.8), 1 + i * 2, z, 1, 2, 1, GREY); b.box(5 - Math.floor(i * 0.8), 1 + i * 2, z, 1, 2, 1, GREY); }
      hoop(b, 0, 14, -1, 8, 1, WHITE);
      hoop(b, 0, 14, 0, 7, 1, 0xffffff, 1);
      b.box(-6, 14, -1, 12, 1, 1, FRAME); b.box(-1, 8, -1, 1, 12, 1, FRAME);
      b.box(-2, 13, -2, 3, 3, 4, GOLD);
      for (const [x, y] of [[-8, 13], [6, 13], [-1, 5], [-1, 21], [-6, 18], [4, 18], [-6, 8], [4, 8]]) b.box(x, y, -2, 2, 2, 4, BLUE);
      break;
    }
    case 4: { // great globe
      steppedPyramid(b, 0, 0, 0, 14, 14, 2, 1, 2, PAVE, WHITE);
      disc(b, 0, 2, 0, 2, 6, FRAME);
      profile(b, 0, 8, 0, [3, 5, 6, 7, 7, 7, 6, 5, 3], 2, (i) => (i % 3 === 1 ? 0x58b060 : GLASS), 0);
      ring(b, 0, 16, 0, 8, 1, 0xffffff, 1, 1);
      mast(b, 0, 26, 0, 4, FRAME, GOLD);
      break;
    }
    default: { // orbital shuttle stack on its pad
      b.box(-8, 0, -8, 16, 1, 16, PAVE);
      paint(b, -8, 5, 16, 1, 0xf0cc30, 1.05);
      disc(b, -1, 1, -1, 2, 22, 0xd87830); cone(b, -1, 23, -1, 2, 3, 0xd87830);
      for (const z of [-5, 3]) { disc(b, -1, 1, z + 0, 1, 18, WHITE); b.box(-2, 19, z - 1, 2, 2, 2, DARKG); }
      b.box(1, 4, -3, 3, 16, 3, WHITE); b.box(2, 20, -2, 2, 4, 2, DARKG);
      b.box(1, 4, -6, 1, 6, 3, WHITE); b.box(1, 4, 0, 1, 6, 3, WHITE);
      b.decal('px', 4, -3, 8, 3, 8, 0xffffff, 1);
      for (const x of [-7, -5]) b.box(x, 1, -2, 1, 28, 1, 0xc4402e);
      for (let y = 5; y < 28; y += 5) b.box(-7, y, -2, 5, 1, 1, 0xc4402e);
      break;
    }
  }
};

const tomb: Gen = (b, { variant }) => {
  switch (variant % 3) {
    case 0: { // garden with a glass monolith
      paint(b, -8, -8, 16, 16, GRASS);
      paint(b, -2, -8, 4, 16, PAVE, 0.05);
      b.box(-3, 0, -4, 6, 1, 4, WHITE);
      const r = block(b, -2, 1, -3, 4, 10, 2, 0x9cd8ec);
      onFace(b, r, 'pz', 1.5, 2, 1, 8, 0xffffff, 1);
      for (const [x, z] of [[-8, -7], [5, -7], [-8, 3], [5, 3]]) tree(b, x, z);
      break;
    }
    case 1: { // dark granite walls lit from below
      pave(b);
      for (const z of [-6, -1, 4]) {
        const w = block(b, -7, 0, z, 14, 4, 2, 0x24282e);
        onFace(b, w, 'pz', 1, 0.5, 12, 0.6, BLUE);
        for (let u = 2; u < 12; u += 3) onFace(b, w, 'pz', u, 2, 1.5, 1, GREY);
        b.box(-7, 4, z, 14, 1, 2, FRAME);
      }
      flag(b, 6, 0, 6, 9, 0xffffff, 1, 5, WHITE);
      break;
    }
    default: { // columbarium cube
      pave(b);
      const r = block(b, -5, 0, -5, 10, 9, 10, WHITE);
      for (let y = 1; y < 8; y += 2) for (const s of ['pz', 'px', 'nz', 'nx'] as const) for (let u = 1; u < 8; u += 2) onFace(b, r, s, u, y, 1.2, 1.2, (u + y) % 5 === 0 ? 0xffe890 : GREY);
      b.box(-6, 9, -6, 12, 1, 12, 0xffffff, 0.9);
      b.box(-1, 10, -1, 2, 3, 2, SHINE);
      tree(b, 5, 5); tree(b, -8, 5);
      break;
    }
  }
};

const tower: Gen = (b, { level }) => {
  if (level === 0) { // cell mast
    const hut = block(b, -6, 0, -4, 5, 3, 5, WHITE);
    onFace(b, hut, 'pz', 1, 0, 2, 2, DARKG);
    b.box(1, 0, 0, 2, 14, 2, GREY);
    for (const [x, z, w, d] of [[0, 2, 4, 1], [0, -1, 4, 1], [3, -1, 1, 4], [0, -1, 1, 4]]) b.box(x, 11, z, w, 4, d, WHITE);
    b.box(0, 9, -1, 4, 1, 4, 0xffffff, 1);
    mast(b, 1, 15, 0, 2, GREY);
  } else if (level === 1) { // wind turbine
    paint(b, -8, -8, 16, 16, 0x78b854);
    disc(b, 0, 0, -1, 3, 1, PAVE);
    disc(b, 0, 1, -1, 2, 7, WHITE);
    b.box(-1, 8, -2, 2, 14, 2, WHITE);
    b.box(-1, 22, -3, 3, 2, 4, 0xffffff, 0.8);
    b.box(-1, 22, 1, 2, 2, 1, DARKG);
    b.box(-1, 24, 2, 1, 10, 1, WHITE);
    for (let i = 1; i <= 7; i++) { b.box(-1 - i, 22 - Math.round(i * 0.6), 2, 1, 2, 1, WHITE); b.box(i, 22 - Math.round(i * 0.6), 2, 1, 2, 1, WHITE); }
  } else if (level === 2) { // communications tower
    dataHall(b, -8, 0, -8, 9, 6, 4);
    disc(b, 1, 0, 1, 3, 12, FRAME);
    disc(b, 1, 12, 1, 2, 14, WHITE);
    for (const y of [9, 16, 22]) { disc(b, 1, y, 1, 4, 1, WHITE); disc(b, 1, y + 1, 1, 3, 1, 0xffffff, 1); }
    for (const [x, y, z] of [[3, 18, -1], [-4, 18, 1], [0, 24, 4]]) { b.box(x, y, z, 2, 3, 1, WHITE); b.box(x, y + 1, z + 1, 1, 1, 1, GREY); }
    mast(b, 1, 26, 1, 8, GREY);
  } else { // observation needle
    ring(b, 0, 0, 0, 7, 1, WHITE, 0, 2);
    for (const [x, z] of [[-5, -1], [3, -1], [-1, -5], [-1, 3]]) { b.box(x, 0, z, 2, 6, 2, WHITE); b.box(x < -1 ? x + 2 : x > -1 ? x - 2 : x, 6, z < -1 ? z + 2 : z > -1 ? z - 2 : z, 2, 6, 2, WHITE); }
    disc(b, 0, 11, 0, 2, 14, WHITE);
    b.box(-1, 12, 2, 1, 12, 1, 0xffffff, 1);
    disc(b, 0, 24, 0, 4, 1, WHITE);
    disc(b, 0, 25, 0, 6, 3, GLASS);
    disc(b, 0, 28, 0, 6, 1, 0xffffff, 1);
    disc(b, 0, 29, 0, 3, 2, WHITE);
    b.box(0, 31, 0, 1, 4, 1, FRAME);
    b.box(0, 35, 0, 1, 1, 1, 0xff4040);
  }
};

const holy_site: Gen = (b, { level }) => {
  pave(b);
  if (level === 0) {
    paint(b, -6, -6, 12, 12, WATER, 0.05);
    b.box(-4, 0, -4, 8, 1, 8, WHITE);
    const r = block(b, -2, 1, -2, 4, 12, 4, 0x9cd8ec);
    fins(b, r, 1, 12, WHITE, 2, 0, 0, 0.5);
    for (const y of [5, 9]) ring(b, 0, y, 0, 4, 1, 0xffffff, 1, 1);
    cone(b, 0, 13, 0, 2, 3, SHINE);
    b.box(0, 16, 0, 1, 2, 1, GOLD);
    for (const x of [-7, 6]) flag(b, x, 0, 5, 8, 0xffffff, 1, 5, WHITE);
    return;
  }
  b.box(-8, 0, -8, 16, 1, 16, WHITE);
  paint(b, -7, 6, 14, 2, WATER, 1.05);
  b.oy = 1;
  sails(b, Math.min(3, level));
  if (level >= 2) ring(b, 0, 10, 0, 7, 1, 0xffffff, 1, 1);
  b.oy = 0;
  flag(b, -8, 1, 4, 9, 0xffffff, 1, 5, WHITE);
  if (level >= 2) flag(b, -8, 1, -8, 12, 0xffffff, 2, 5, WHITE);
  if (level >= 3) { for (const z of [-8, 7]) { b.box(7, 1, z, 1, 12, 1, SHINE); b.box(7, 13, z, 1, 1, 1, 0xfff0a0); } }
};

const ruin: Gen = (b, { variant }) => {
  paint(b, -7, -7, 14, 14, 0x5c6064);
  const shard = (x: number, z: number): void => { b.box(x, 0, z, 1 + ((x + z) & 1), 1, 1, (x + z) & 2 ? 0x7cb4cc : FRAME); };
  switch (variant % 3) {
    case 0: { // snapped glass tower
      const a = block(b, -6, 0, -6, 8, 6, 8, 0x4c7488);
      ribbons(b, a, 2.5, 2, 3, 0.5, GREY);
      onFace(b, a, 'pz', 2, 1, 2, 3, DARK, 0, 2); onFace(b, a, 'px', 4, 3, 3, 3, DARK, 0, 2);
      b.box(-6, 6, -6, 3, 5, 8, 0x4c7488); b.box(-6, 11, -6, 2, 3, 3, 0x4c7488);
      b.box(-3, 6, -6, 2, 2, 3, GREY);
      for (const [x, z, h] of [[-6, 1, 4], [1, -6, 5], [1, 1, 2]]) b.box(x, 6, z, 1, h, 1, DARKG);
      b.box(1, 0, 3, 6, 2, 3, 0x4c7488);
      for (const [x, z] of [[3, -3], [5, 0], [-4, 5], [-1, 4], [6, 5], [4, -6]]) shard(x, z);
      break;
    }
    case 1: { // smashed solar farm
      for (const [x, z, tilt] of [[-7, -6, 3], [1, -6, 1], [-7, 1, 1]]) solar(b, x, 0, z, 6, tilt, 0x18224c, 0x3c4c80);
      b.box(2, 0, 1, 5, 1, 4, 0x18224c); b.box(4, 1, 3, 1, 6, 1, GREY); b.box(2, 6, 3, 3, 1, 2, FRAME);
      paint(b, -1, -1, 5, 5, 0x2a2622, 0.05);
      for (const [x, z] of [[-3, -1], [0, 5], [6, -2], [-6, 6]]) shard(x, z);
      break;
    }
    default: { // fallen dish and burnt hall
      const r = block(b, -7, 0, -7, 9, 3, 6, 0x3a4048);
      onFace(b, r, 'pz', 2, 0, 3, 2, DARK);
      b.box(-7, 3, -7, 3, 2, 6, 0x3a4048);
      ring(b, 3, 0, 2, 4, 2, FRAME, 0, 2); b.box(2, 0, 1, 3, 1, 3, GREY);
      b.box(-6, 0, 2, 1, 8, 1, GREY); b.box(-6, 7, 2, 5, 1, 1, GREY);
      for (const [x, z] of [[-3, 1], [0, 6], [6, -4], [-5, 5], [4, -6]]) shard(x, z);
      break;
    }
  }
};

const banner: Gen = (b, { variant }) => {
  b.box(-2, 0, -2, 4, 1, 4, WHITE);
  paint(b, -2, -2, 4, 4, BLUE, 1.05);
  b.box(0, 1, 0, 1, 20, 1, WHITE);
  b.box(0, 21, 0, 1, 1, 1, LED);
  const tall = variant % 2 === 1;
  const w = tall ? 4 : 7, h = tall ? 10 : 6, y = tall ? 9 : 13;
  b.box(1, y, 0, w, h, 1, 0xffffff, 1);
  b.box(1, y + h, 0, w, 1, 1, FRAME);
  b.decal('pz', 1, 2, y + 2, w - 2, 1, WHITE); b.decal('nz', 0, 2, y + 2, w - 2, 1, WHITE);
  b.decal('pz', 1, 2, y + 4, Math.max(1, w - 4), 1, 0xffe890); b.decal('nz', 0, 2, y + 4, Math.max(1, w - 4), 1, 0xffe890);
};

export const INFORMATION: EraSet = {
  house, farm, pasture, lumber_camp, mine, dock, market, workshop, granary, shrine, temple, palace,
  fort, barracks, library, monument, tomb, tower, holy_site, ruin, banner,
};

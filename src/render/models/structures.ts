import type { ModelKind } from '../contract';
import type { VoxelBuilder } from './builder';
import { kitFor } from './kits';
import type { Gen } from './kit';
import { chimney, cone, disc, dome, fenceRect, flag, gable, hip, stairsPz } from './shapes';
import { barrel, cow, crate, haystack, horse, sack, sheep } from './animals';
import { house, farm } from './homesteads';
import { CIVIC_GENS } from './civic';
import { LANDMARK_GENS } from './landmarks';


const WOOD = 0x8a5d34, WOOD2 = 0x6b4426, LOG = 0x93633a, LOGEND = 0xd8ae72, GREY = 0x8a8c92, GREYD = 0x6c6e75;

// ------------------------------------------------------------------------------------------------
const pasture: Gen = (b, { style, level, variant }) => {
  const K = kitFor(style);
  fenceRect(b, -8, -8, 16, 16, WOOD, WOOD2, 2);
  const v = variant % 3;
  const spots: [number, number][] = [[-5, -4], [0, -2], [-3, 2]];
  if (level >= 1) spots.push([2, 4]);
  spots.forEach(([x, z], i) => {
    if (v === 0) sheep(b, x, z);
    else if (v === 1) cow(b, x - 1, z, 0, i % 2 ? 0x6b4a2e : 0xeee6d6);
    else horse(b, x - 1, z, 0, i % 2 ? 0x7a4a2a : 0xc8c0b0);
  });
  if (level >= 2) K.hall(b, 3, -7, 5, 5, 4, { noWindows: true, door: false });
  b.box(-7, 0, 5, 3, 1, 1, 0x5a3d26); // trough
  if (level >= 3) { haystack(b, 5, 3, 0, 2); }
};

const lumber_camp: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  // log pile
  const logs = (x: number, z: number, n: number) => {
    for (let i = 0; i < n; i++) b.box(x + i * 2, 0, z, 2, 2, 7, i % 2 ? LOG : 0x84552d);
    for (let i = 0; i < n - 1; i++) b.box(x + 1 + i * 2, 2, z, 2, 2, 7, i % 2 ? 0x84552d : LOG);
    for (let i = 0; i < n; i++) b.decal('pz', z + 7, x + i * 2, 0, 2, 2, LOGEND);
    for (let i = 0; i < n - 1; i++) b.decal('pz', z + 7, x + 1 + i * 2, 2, 2, 2, LOGEND);
  };
  logs(-8, -7, level >= 2 ? 4 : 3);
  // stump + axe
  b.box(2, 0, -6, 3, 2, 3, LOG);
  b.decal('py', 2, 2, -6, 3, 3, LOGEND);
  b.box(3, 2, -5, 1, 3, 1, 0x6b4426);
  b.box(3, 4, -4, 2, 1, 1, 0xc8ccd4);
  // saw frame
  b.box(-4, 0, 1, 1, 4, 1, WOOD2); b.box(-1, 0, 1, 1, 4, 1, WOOD2);
  b.box(-4, 0, 4, 1, 4, 1, WOOD2); b.box(-1, 0, 4, 1, 4, 1, WOOD2);
  b.box(-4, 3, 1, 4, 1, 1, WOOD2); b.box(-4, 3, 4, 4, 1, 1, WOOD2);
  b.box(-5, 4, 2, 6, 2, 2, LOG);
  b.decal('nx', -5, 2, 4, 2, 2, LOGEND);
  // sawdust
  b.decal('py', 1, -6, 0, 5, 7, 0xd8c08a);
  // cabin
  K.hall(b, 2, 0, 5, 6, level >= 1 ? 5 : 4, { noWindows: level === 0 });
  if (level >= 3) logs(-8, 1, 2);
};

const mine: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  b.box(-8, 0, -7, 16, 4, 12, GREY);
  b.box(-7, 4, -6, 13, 2, 10, 0x9a9ca3);
  b.box(-5, 6, -5, 9, 2, 7, 0xa8aab1);
  b.box(-2, 8, -4, 4, 1, 4, 0xb4b6bd);
  for (const [x, y, z] of [[-6, 2, 5], [3, 1, 5], [-2, 5, 4], [4, 4, 4]]) b.decal('pz', z + 1, x, y, 2, 1, 0x6c6e75);
  for (const [x, z] of [[-8, -2], [-8, 1], [7, -3]]) b.decal(x < 0 ? 'nx' : 'px', x < 0 ? -8 : 8, z, 1, 2, 1, 0xd89a3a);
  // adit with timber frame
  b.box(-3, 0, 5, 1, 4, 1, WOOD2); b.box(2, 0, 5, 1, 4, 1, WOOD2);
  b.box(-3, 4, 5, 6, 1, 1, WOOD);
  b.decal('pz', 5, -2, 0, 4, 4, 0x15161a);
  // tracks + ore cart
  b.decal('py', 1, -2, 5, 1, 3, 0x6a4a2a); b.decal('py', 1, 1, 5, 1, 3, 0x6a4a2a);
  b.box(-1, 0, 6, 3, 2, 2, 0x5a4a3a);
  b.box(-1, 2, 6, 3, 1, 2, 0xd89a3a);
  b.decal('pz', 8, -1, 0, 1, 1, 0x222222); b.decal('pz', 8, 1, 0, 1, 1, 0x222222);
  // ore pile
  b.box(5, 0, 5, 3, 1, 3, 0x6a5040);
  b.box(6, 1, 6, 2, 1, 2, 0xd89a3a);
  if (level >= 1) {
    // headframe with wheel on top
    b.box(-6, 8, -2, 1, 5, 1, WOOD2); b.box(-3, 8, -2, 1, 5, 1, WOOD2);
    b.box(-6, 12, -2, 4, 1, 1, WOOD); b.box(-5, 13, -2, 2, 1, 1, 0xc8ccd4);
  }
  if (level >= 2) K.hall(b, -8, 1, 4, 4, 3, { noWindows: true, door: false });
  if (level >= 3) { chimney(b, 4, 6, -3, 5, 0x6c6e75); }
};

const dock: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  // water beside the pier (the dock tile is a coast tile) + ripples
  b.decal('py', 0, 2, -8, 6, 16, 0x4a8ed0);
  for (let z = -7; z < 7; z += 4) b.decal('py', 0, 4 + (z & 1), z, 2, 1, 0x8ec4f0);
  // pier along z
  b.box(-2, 1, -8, 4, 1, 15, 0xb89258);
  for (let z = -7; z < 7; z += 3) b.decal('py', 2, -2, z, 4, 1, 0x987844);
  for (let z = -8; z < 7; z += 4) { b.box(-3, 0, z, 1, 3, 1, WOOD2); b.box(2, 0, z, 1, 3, 1, WOOD2); }
  // moored boat
  b.box(3, 0, -6, 4, 1, 9, 0x8a5a30);
  b.box(3, 1, -7, 1, 1, 11, 0x8a5a30); b.box(6, 1, -7, 1, 1, 11, 0x8a5a30);
  b.box(4, 1, -6, 2, 1, 9, 0xa87a46);
  b.box(4, 2, -2, 1, 6, 1, WOOD2);
  b.box(5, 3, -2, 1, 4, 3, 0xffffff, 0.9);
  b.box(3, 1, 3, 4, 1, 1, 0x8a5a30);
  crate(b, -1, 3, 2); barrel(b, 0, -1, 2);
  if (level >= 1) K.hall(b, -8, 1, 5, 5, 4, { noWindows: true });
  if (level >= 2) { crate(b, -7, -4); crate(b, -5, -4); barrel(b, -7, -7); }
  if (level >= 3) { b.box(-6, 0, -8, 1, 8, 1, WOOD2); b.box(-6, 8, -8, 6, 1, 1, WOOD2); b.box(-1, 5, -8, 1, 3, 1, 0xc8ccd4); }
};

const market: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  b.box(-8, 0, -8, 16, 1, 16, 0xcdb98c);
  for (let i = 0; i < 12; i++) b.decal('py', 1, -8 + ((i * 5) % 15), -8 + ((i * 7) % 15), 1, 1, 0xb8a47a);
  const stall = (x: number, z: number, i: number) => {
    const goods = [0xd0403a, 0xe0b848, 0x4a86c0, 0x5aa83e];
    b.box(x, 1, z + 3, 6, 2, 2, K.trim === K.wall ? WOOD : K.trim);
    for (let g = 0; g < 4; g++) b.box(x + 1 + g, 3, z + 3, 1, 1, 1, goods[(g + i) % 4]);
    for (const px of [x, x + 5]) { b.box(px, 1, z, 1, 5, 1, WOOD2); b.box(px, 1, z + 4, 1, 5, 1, WOOD2); }
    // striped awning in the realm colour
    for (let s = 0; s < 6; s++) b.box(x + s, 6, z - 1, 1, 1, 7, s % 2 ? 0xf4ecd8 : 0xffffff, s % 2 ? 0 : 1);
    b.box(x, 5, z + 6, 6, 1, 1, 0xffffff, 1);
  };
  stall(-7, -7, 0);
  if (level >= 1) stall(1, -7, 1);
  if (level >= 2) stall(-7, 0, 2);
  if (level >= 3) stall(1, 0, 3);
  if (level === 0) { crate(b, 2, -2); barrel(b, 4, -4); sack(b, 0, 2); }
  if (level >= 1) { crate(b, -2, 1); }
  if (level >= 2) {
    // well / fountain in the middle
    b.box(-1, 1, -1, 3, 1, 3, 0x9a9ca3); b.box(0, 2, 0, 1, 1, 1, 0x4a86c0);
  }
  if (level >= 3) flag(b, 3, 1, 4, 10);
};

const workshop: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const w = 8 + (level >= 2 ? 1 : 0), d = 7;
  const top = K.hall(b, -7, -7, w, d, 5, { ridgeX: true });
  chimney(b, -7 + w - 3, 4, -6, top - 3, 0x77746e);
  b.decal('pz', -7 + d, -4, 0, 2, 2, 0xf08a28); // forge glow
  b.decal('px', -7 + w, -4, 1, 2, 1, 0xf5c035);
  // anvil + barrel + wood
  b.box(1, 0, 2, 3, 1, 2, 0x55575e); b.box(0, 1, 2, 5, 1, 2, 0x72747c); b.box(1, 2, 2, 1, 1, 1, 0x55575e);
  barrel(b, 4, -1, 0, 0x4a6a8a);
  b.box(-6, 0, 3, 5, 1, 2, WOOD); b.box(-5, 1, 3, 4, 1, 2, WOOD2);
  if (level >= 1) { crate(b, 5, 4); b.box(-1, 0, 6, 2, 1, 1, 0x8a8c92); }
  if (level >= 3) chimney(b, -6, 4, 0, top - 3, 0x77746e);
};

const granary: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const silo = (cx: number, cz: number, r: number, h: number, lift: number) => {
    for (const [px, pz] of [[cx - r + 1, cz - r + 1], [cx + r - 2, cz - r + 1], [cx - r + 1, cz + r - 2], [cx + r - 2, cz + r - 2]]) b.box(px, 0, pz, 1, lift, 1, WOOD2);
    disc(b, cx, lift, cz, r, h, K.wall);
    disc(b, cx, lift + 2, cz, r, 1, K.trim);
    disc(b, cx, lift + h - 2, cz, r, 1, K.trim);
    b.decal('pz', cz + r, cx - 1, lift, 2, 3, K.dark);
    if (style === 'adobe') { const t = dome(b, cx, lift + h, cz, r, 0xecd3a4); b.box(cx, t, cz, 1, 1, 1, 0xc99a62, 0.6); }
    else cone(b, cx, lift + h, cz, r + 1, r + 2, K.roof, 0.6);
  };
  const lift = style === 'adobe' || style === 'stone' || style === 'marble' ? 1 : 2;
  const r = level >= 2 ? 3 : 4;
  silo(level >= 1 ? -3 : 0, level >= 1 ? -2 : 0, r, 6 + (level >= 3 ? 1 : 0), lift);
  if (level >= 1) silo(4, 3, 3, 5, lift);
  if (level >= 3) silo(-4, 5, 2, 4, lift);
  sack(b, 6, -6); sack(b, 4, -6, 0, 0xe0d0a8);
  if (level === 0) sack(b, 5, 5);
  void hip; void gable; void stairsPz;
};

export const STRUCT_GENS: Partial<Record<ModelKind, Gen>> = {
  house, farm, pasture, lumber_camp, mine, dock, market, workshop, granary,
  ...CIVIC_GENS,
  ...LANDMARK_GENS,
};

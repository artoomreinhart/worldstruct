// Monuments, tombs, ruins, siege camps, banners and flames.
import type { ArchStyle } from '../../core/types';
import type { ModelKind } from '../contract';
import type { Gen } from './kit';
import { kitFor } from './kits';
import { flag, gable, hip, steppedPyramid } from './shapes';

const GOLD = 0xe0b848;
const MON: Record<ArchStyle, [number, number, number]> = {
  timber: [0x9a9a92, 0x7a7a74, GOLD],
  stone: [0xa0a2a8, 0x80828a, GOLD],
  adobe: [0xd9b480, 0xc09a64, GOLD],
  marble: [0xf0ece0, 0xd5d0c2, GOLD],
  pagoda: [0xd8d0c0, 0xb42b2b, GOLD],
  yurt: [0x9a8f80, 0x7a6f60, GOLD],
  jungle: [0x96a38c, 0x5d8f45, GOLD],
  nordic: [0x7a7a82, 0x5e5e66, 0xcaa45c],
};
const pal = (s: ArchStyle) => MON[s] ?? MON.stone;
const DARK = 0x15161a, MOSS = 0x5d8f45;

const monument: Gen = (b, { style, level, variant }) => {
  const [m, m2, g] = pal(style);
  switch (variant % 6) {
    case 0: { // obelisk
      b.box(-6, 0, -6, 12, 1, 12, m2);
      b.box(-5, 1, -5, 10, 1, 10, m);
      b.box(-4, 2, -4, 8, 1, 8, m2);
      b.box(-2, 3, -2, 4, 11, 4, m);
      b.box(-1, 14, -1, 2, 4, 2, m);
      b.box(-1, 18, -1, 2, 1, 2, g);
      for (const y of [5, 8, 11]) {
        b.decal('pz', 2, -1, y, 2, 1, m2); b.decal('px', 2, -1, y, 2, 1, m2);
        b.decal('nz', -2, -1, y, 2, 1, m2); b.decal('nx', -2, -1, y, 2, 1, m2);
      }
      b.box(-2, 3, -2, 4, 1, 4, g);
      break;
    }
    case 1: { // colossus
      b.box(-6, 0, -6, 12, 2, 12, m2);
      b.box(-5, 2, -5, 10, 2, 10, m);
      b.box(-3, 4, -1, 3, 6, 3, m); b.box(0, 4, -1, 3, 6, 3, m);
      b.box(-3, 9, -1, 6, 1, 3, g);
      b.box(-3, 10, -1, 6, 6, 3, m);
      b.box(-5, 10, -1, 2, 6, 3, m); b.box(3, 10, -1, 2, 6, 3, m);
      b.box(-5, 15, -1, 2, 1, 3, g); b.box(3, 15, -1, 2, 1, 3, g);
      b.box(-2, 16, -1, 4, 3, 3, m);
      b.box(-2, 19, -1, 4, 1, 3, 0xffffff, 1);
      b.box(-1, 20, 0, 2, 1, 1, g);
      b.decal('pz', 2, -1, 17, 2, 1, m2);
      break;
    }
    case 2: { // great pyramid
      const top = steppedPyramid(b, 0, 0, 0, 16, 16, 8, 2, 1, m, m2);
      b.box(-1, top, -1, 2, 1, 2, g);
      b.decal('pz', 8, -1, 0, 2, 3, DARK);
      for (let i = 0; i < 7; i++) b.decal('pz', 8 - i, -1, i * 2, 2, 2, m2);
      break;
    }
    case 3: { // ziggurat
      b.box(-7, 0, -7, 14, 3, 14, m2);
      b.box(-5, 3, -5, 10, 3, 10, m);
      b.box(-3, 6, -3, 6, 3, 6, m2);
      for (let i = 0; i < 3; i++) b.decal('pz', 7 - i * 2, -1, i * 3, 2, 3, g === GOLD ? 0xc9b890 : g);
      b.box(-2, 9, -2, 4, 3, 4, m);
      b.decal('pz', 2, -1, 9, 2, 2, DARK);
      hip(b, -3, 12, -3, 6, 6, 0xffffff, { tint: 1, capCol: g, capTint: 0 });
      break;
    }
    case 4: { // stone circle
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const x = Math.round(Math.cos(a) * 6) - 1, z = Math.round(Math.sin(a) * 6) - 1;
        b.box(x, 0, z, 2, 5 + (i % 3), 2, i % 2 ? m : m2);
        b.decal('pz', z + 2, x, 3, 2, 1, i % 2 ? m2 : m);
      }
      b.box(-2, 0, -2, 4, 2, 4, m2);
      b.box(-1, 2, -1, 2, 6, 2, m);
      b.box(-1, 8, -1, 2, 1, 2, g);
      flag(b, 0, 8, 0, 4);
      break;
    }
    case 5: { // triumphal arch
      b.box(-7, 0, -3, 14, 1, 6, m2);
      b.box(-6, 1, -2, 3, 10, 4, m); b.box(3, 1, -2, 3, 10, 4, m);
      b.box(-6, 11, -2, 12, 3, 4, m);
      b.box(-7, 14, -2, 14, 1, 4, m2);
      b.box(-5, 15, -1, 10, 2, 2, 0xffffff, 1);
      b.box(-2, 17, -1, 4, 2, 2, g);
      b.box(-1, 19, 0, 1, 1, 1, g);
      b.decal('pz', 2, -5, 12, 10, 1, g);
      b.decal('nz', -2, -5, 12, 10, 1, g);
      b.decal('pz', 2, -6, 3, 3, 1, m2); b.decal('pz', 2, 3, 3, 3, 1, m2);
      break;
    }
  }
  void level;
};

const tomb: Gen = (b, { style, level, variant }) => {
  const [m, m2, g] = pal(style);
  switch (variant % 3) {
    case 0: { // barrow
      const r = 7;
      let y = 0, k = 0;
      while (k < r) {
        const rad = Math.max(1, Math.round(Math.sqrt(r * r - k * k * 1.6)));
        const w = rad * 2;
        b.box(-rad, y, -rad, w, 1, w, k > 3 ? 0x6fa04a : 0x5f8f42);
        y++; k++;
        if (rad <= 1) break;
      }
      b.box(-3, 0, 4, 6, 4, 4, m);
      b.box(-3, 4, 4, 6, 1, 4, m2);
      b.decal('pz', 8, -1, 0, 2, 3, DARK);
      b.box(-4, 0, 3, 1, 5, 1, m2); b.box(3, 0, 3, 1, 4, 1, m2);
      break;
    }
    case 1: { // mausoleum
      b.box(-6, 0, -6, 12, 1, 12, m2);
      b.box(-4, 1, -4, 8, 6, 8, m);
      for (const [x, z] of [[-5, -5], [4, -5], [-5, 4], [4, 4]]) b.box(x, 1, z, 1, 6, 1, m2);
      b.box(-5, 7, -5, 10, 1, 10, m2);
      b.decal('pz', 4, -1, 1, 2, 4, DARK);
      const top = hip(b, -4, 8, -4, 8, 8, m2, { tint: 0.6, rise: 1, inset: 1 });
      b.box(0, top, 0, 1, 2, 1, g);
      break;
    }
    case 2: { // stepped tomb with sealed door
      const top = steppedPyramid(b, 0, 0, 0, 12, 12, 3, 2, 2, m, m2);
      b.box(-2, top, -2, 4, 2, 4, m2);
      b.decal('pz', 6, -1, 0, 2, 3, DARK);
      b.box(-1, top + 2, -1, 2, 1, 2, g);
      flag(b, 5, 0, 5, 8, 0xffffff);
      break;
    }
  }
  void level;
};

const ruin: Gen = (b, { style, variant }) => {
  const K = kitFor(style);
  const m = K.wall, m2 = K.trim === K.wall ? 0x9a9a92 : K.trim;
  const rub = (x: number, z: number, y = 0) => { b.box(x, y, z, 1 + ((x + z) & 1), 1, 1 + ((x * z) & 1), m2); };
  switch (variant % 3) {
    case 0: { // broken walls and an arch remnant
      b.box(-7, 0, -6, 4, 5, 2, m); b.box(-3, 0, -6, 3, 3, 2, m); b.box(0, 0, -6, 2, 4, 2, m);
      b.box(-7, 0, -4, 2, 3, 6, m); b.box(-7, 0, 2, 2, 1, 2, m);
      b.box(4, 0, -2, 2, 7, 2, m); b.box(4, 7, -2, 3, 1, 2, m2); b.box(4, 0, 3, 2, 3, 2, m);
      b.box(1, 0, 4, 2, 1, 2, m2);
      rub(-2, 0); rub(1, 1); rub(-4, 3); rub(2, -3); rub(6, 5);
      b.decal('py', 5, -7, -6, 3, 2, MOSS); b.decal('py', 7, 4, -2, 2, 2, MOSS);
      b.decal('pz', -4, -7, 0, 2, 1, MOSS);
      break;
    }
    case 1: { // toppled columns
      b.box(-7, 0, -7, 14, 1, 14, m2);
      b.box(-5, 1, -5, 2, 7, 2, m); b.box(-1, 1, -5, 2, 4, 2, m); b.box(3, 1, -5, 2, 6, 2, m);
      b.box(-5, 1, 1, 2, 2, 2, m);
      b.box(-2, 1, 2, 6, 2, 2, m); b.decal('px', 4, 2, 1, 2, 2, 0xe8e4d8);
      b.box(2, 1, 5, 4, 2, 2, m); b.decal('px', 6, 5, 1, 2, 2, 0xe8e4d8);
      rub(-6, 5, 1); rub(6, 0, 1); rub(0, 6, 1);
      b.decal('py', 1, -7, 4, 3, 3, MOSS);
      break;
    }
    case 2: { // burnt foundations
      b.box(-7, 0, -7, 14, 1, 1, m2); b.box(-7, 0, -6, 1, 1, 12, m2); b.box(6, 0, -6, 1, 3, 12, m); b.box(-6, 0, 5, 5, 1, 1, m2);
      b.box(-7, 0, -7, 2, 4, 2, m); b.box(4, 0, -7, 3, 5, 2, m);
      for (const [x, z, h] of [[-3, -2, 4], [0, 1, 2], [2, -3, 3], [-4, 3, 2]]) b.box(x, 1, z, 1, h, 1, 0x2a2420);
      b.decal('py', 1, -5, -5, 9, 9, 0x3a322c);
      b.decal('py', 1, -2, 0, 2, 2, 0x1c1814);
      rub(0, -4, 1); rub(3, 2, 1);
      break;
    }
  }
};

const siege_camp: Gen = (b) => {
  b.decal('py', 0, -8, -8, 16, 16, 0xa08a5a);
  const tent = (x: number, z: number) => {
    b.box(x, 0, z, 6, 1, 5, 0xd8c8a0);
    gable(b, x, 1, z, 6, 5, 0xffffff, { rise: 1, inset: 1, ridgeX: false, tint: 0.85 });
    b.decal('pz', z + 5, x + 2, 0, 2, 2, 0x3a2a1a);
  };
  tent(-8, -8); tent(-1, -8);
  // sharpened stakes
  for (let i = 0; i < 4; i++) { b.box(-8 + i * 3, 0, 7, 1, 3 + (i % 2), 1, 0x9a6b3c); b.box(2 + i * 2, 0, 7, 1, 3 + (i % 2), 1, 0x9a6b3c); }
  b.box(7, 0, -2, 1, 3, 1, 0x9a6b3c); b.box(7, 0, 1, 1, 4, 1, 0x9a6b3c);
  // catapult facing +x
  b.box(-5, 0, -1, 8, 1, 1, 0x6b4426); b.box(-5, 0, 3, 8, 1, 1, 0x6b4426);
  b.box(-4, 0, 0, 1, 1, 3, 0x6b4426); b.box(1, 0, 0, 1, 1, 3, 0x6b4426);
  b.box(-4, 1, -2, 2, 2, 1, 0x2a2018); b.box(-4, 1, 4, 2, 2, 1, 0x2a2018); b.box(1, 1, -2, 2, 2, 1, 0x2a2018); b.box(1, 1, 4, 2, 2, 1, 0x2a2018);
  b.box(-1, 1, -1, 1, 5, 1, 0x7a5230); b.box(-1, 1, 3, 1, 5, 1, 0x7a5230);
  b.box(-1, 5, 0, 1, 1, 3, 0x7a5230);
  for (let i = 0; i < 6; i++) b.box(-6 + i, 2 + Math.floor(i * 0.9), 1, 1, 1, 1, 0x9a6b3c);
  b.box(-7, 1, 0, 2, 2, 3, 0x888a92);
  b.box(3, 7, 0, 3, 1, 3, 0x6b4426); b.box(4, 8, 1, 1, 1, 1, 0x888a92);
  flag(b, 4, 0, 4, 8, 0xcc3333);
  b.box(5, 0, -6, 2, 1, 2, 0x2a2420); b.box(5, 1, -6, 1, 1, 1, 0xf08a28);
};

const banner: Gen = (b, { variant }) => {
  b.box(-2, 0, -2, 4, 1, 4, 0x8a8c92);
  b.box(0, 1, 0, 1, 15, 1, 0x4a3320);
  b.box(0, 16, 0, 1, 1, 1, GOLD);
  if (variant % 2 === 0) {
    b.box(1, 9, 0, 5, 6, 1, 0xffffff, 1);
    b.box(1, 7, 0, 1, 2, 1, 0xffffff, 1); b.box(3, 8, 0, 1, 1, 1, 0xffffff, 1); b.box(5, 8, 0, 1, 1, 1, 0xffffff, 1);
    b.decal('pz', 1, 2, 11, 2, 2, GOLD, 0);
    b.decal('nz', 0, 2, 11, 2, 2, GOLD, 0);
  } else {
    b.box(-3, 14, 0, 7, 1, 1, 0x4a3320);
    b.box(-3, 7, 0, 3, 7, 1, 0xffffff, 1); b.box(1, 7, 0, 3, 7, 1, 0xffffff, 0.8);
    b.box(-3, 6, 0, 1, 1, 1, 0xffffff, 1); b.box(-1, 6, 0, 1, 1, 1, 0xffffff, 1); b.box(1, 6, 0, 1, 1, 1, 0xffffff, 0.8); b.box(3, 6, 0, 1, 1, 1, 0xffffff, 0.8);
    b.decal('pz', 1, -2, 9, 1, 3, GOLD); b.decal('pz', 1, 2, 9, 1, 3, GOLD);
  }
};

const flame: Gen = (b, { variant }) => {
  const R = 0xe0481a, O = 0xf08a28, Y = 0xf8c838, W = 0xfff4c0;
  switch (variant % 3) {
    case 0:
      b.box(-3, 0, -3, 6, 2, 6, R); b.box(-2, 2, -2, 4, 3, 4, O); b.box(-1, 5, -1, 2, 3, 2, Y); b.box(0, 8, 0, 1, 2, 1, Y); b.box(-1, 2, -1, 2, 3, 2, W);
      break;
    case 1:
      b.box(-2, 0, -2, 4, 3, 4, R); b.box(-1, 3, -1, 3, 4, 3, O); b.box(-1, 7, -1, 2, 3, 2, Y); b.box(0, 10, 0, 1, 2, 1, Y); b.box(0, 3, 0, 1, 5, 1, W);
      b.box(-3, 0, 1, 1, 2, 1, O); b.box(2, 0, -3, 1, 2, 1, Y);
      break;
    case 2:
      for (const [x, z, h] of [[-4, -2, 4], [0, 1, 6], [-1, -4, 3], [3, -1, 4]]) {
        b.box(x, 0, z, 3, 2, 3, R); b.box(x, 2, z, 2, Math.max(1, h - 2), 2, O); b.box(x, h, z, 1, 2, 1, Y);
      }
      break;
  }
};

export const LANDMARK_GENS: Partial<Record<ModelKind, Gen>> = { monument, tomb, ruin, siege_camp, banner, flame };

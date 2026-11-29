// Tech age 5, Stellar (far future): dark indigo hulls plated in silver, violet and electric-blue energy,
// needle arcologies, levitating decks and halo rings, spaceports and starships. Floating parts are
// separated from what is below by a clear gap, usually bridged by a thin beam.
// Ownership shows on halo rings, fins, hull stripes and holographic banners.
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { disc, dome, person } from '../shapes';
import { cow, horse, sheep } from '../animals';
import {
  CROPS, FLEECE, SKIN, block, crystal, fins, hoop, onFace, paint, profile, ribbon, ribbons, ring,
  waterPatch, type EraSet, type Rect,
} from './buildingsKit';

const HULL = 0x424872, HULL2 = 0x2a2e4c, SILVER = 0xdce0f4, SILVER2 = 0x969ec6, PAD = 0x565a78;
const VIOLET = 0xa458ff, MAG = 0xe874ff, CYAN = 0x44d4ff, BEAM = 0xc4a4ff, CORE = 0xf8eeff, GOLD = 0xf8cc60;
const GROW = 0x58d870;

function deck(b: VoxelBuilder, lines = true): void {
  paint(b, -8, -8, 16, 16, PAD);
  if (lines) {
    paint(b, -7, -0.25, 14, 0.5, VIOLET, 0.03);
    paint(b, -0.25, -7, 0.5, 6.75, CYAN, 0.03); paint(b, -0.25, 0.25, 0.5, 6.75, CYAN, 0.03);
  }
}

/** Levitating deck: a thin glowing underside, a hull rim and a silver top. Returns top y. */
function floater(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, glow = CYAN, top = SILVER): number {
  disc(b, cx, y, cz, Math.max(1, r - 1), 1, glow);
  disc(b, cx, y + 1, cz, r, 1, HULL);
  disc(b, cx, y + 2, cz, Math.max(1, r - 1), 1, top);
  return y + 3;
}

/** Energy orb. */
function orb(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, col = VIOLET, core = CORE): number {
  if (r <= 1) { b.box(cx - 1, y, cz - 1, 2, 2, 2, core); return y + 2; }
  const radii = r === 2 ? [1, 2, 2, 1] : r === 3 ? [2, 3, 3, 3, 2] : [2, 3, 4, 4, 4, 3, 2];
  return profile(b, cx, y, cz, radii, 1, (i) => (i === Math.floor(radii.length / 2) ? core : col));
}

const beam = (b: VoxelBuilder, x: number, y: number, z: number, h: number, col = BEAM): void => {
  b.box(x, y, z, 1, h, 1, col);
};

/** Dark hull volume with glowing deck seams. */
function hull(
  b: VoxelBuilder, x: number, y: number, z: number, w: number, h: number, d: number,
  glow = CYAN, step = 3, col = HULL,
): Rect {
  const r = block(b, x, y, z, w, h, d, col);
  ribbons(b, r, y + 1.5, Math.floor((h - 1) / step), step, 0.6, glow, 1);
  return r;
}

/** Silver blade-fin buttress against one side, shrinking as it rises. */
function buttress(b: VoxelBuilder, dx: number, dz: number, reach: number, h: number, w = 2, y = 0, col = SILVER): void {
  for (let i = 0; i < 4; i++) {
    const o = Math.round(reach - (i * 2));
    if (o <= 0) break;
    const hh = Math.max(1, Math.round((h * (i + 1)) / 4));
    if (dx) b.box(dx > 0 ? o - 2 : -o, y, -w / 2, 2, hh, w, i === 0 ? SILVER2 : col);
    else b.box(-w / 2, y, dz > 0 ? o - 2 : -o, w, hh, 2, i === 0 ? SILVER2 : col);
  }
}

/** Starship facing +x. `len` is the overall length (at least 8); occupies z..z+4. */
export function starship(b: VoxelBuilder, x: number, y: number, z: number, len: number, body = SILVER, glow = CYAN): void {
  b.box(x, y, z + 1, 1, 2, 2, glow);
  b.box(x + 1, y, z + 1, len - 3, 2, 2, body);
  b.box(x + len - 2, y, z + 1, 1, 1, 2, body);
  b.box(x + len - 1, y, z + 1, 1, 1, 1, SILVER2);
  b.box(x + len - 5, y + 2, z + 1, 2, 1, 2, VIOLET);
  // swept wings
  b.box(x + 1, y, z, 4, 1, 1, HULL); b.box(x + 1, y, z + 3, 4, 1, 1, HULL);
  b.box(x + 1, y, z - 1, 2, 1, 1, 0xffffff, 1); b.box(x + 1, y, z + 4, 2, 1, 1, 0xffffff, 1);
  // tail fin
  b.box(x + 1, y + 2, z + 1, 2, 2, 1, 0xffffff, 1);
}

const house: Gen = (b, { level, variant }) => {
  const v = variant % 2;
  deck(b, level < 2);
  if (level === 0) {
    if (v === 0) {
      disc(b, -1, 0, -1, 6, 2, HULL);
      ring(b, -1, 2, -1, 6, 1, VIOLET);
      disc(b, -1, 2, -1, 4, 2, SILVER2);
      disc(b, -1, 3, -1, 4, 1, CYAN);
      const t = dome(b, -1, 4, -1, 4, SILVER);
      b.box(-2, t, -2, 2, 1, 2, CORE);
      b.box(3, 0, -6, 1, 9, 3, 0xffffff, 1);
      b.box(-2, 1, 5, 2, 2, 1, CYAN);
    } else {
      const a = hull(b, -7, 0, -6, 8, 4, 8, CYAN, 2);
      onFace(b, a, 'pz', 3, 0, 2, 2, CORE, 0, 1);
      b.box(-6, 4, -6, 6, 1, 8, SILVER); b.box(-6, 5, -6, 4, 1, 8, SILVER2); b.box(-6, 6, -6, 2, 1, 8, 0xffffff, 1);
      const c = hull(b, 2, 0, 0, 5, 3, 6, VIOLET, 2);
      onFace(b, c, 'px', 2, 0, 2, 2, CORE, 0, 1);
      b.box(2, 3, 0, 5, 1, 6, SILVER); b.box(3, 4, 1, 3, 1, 4, SILVER2);
      floater(b, 4, 7, -4, 3, VIOLET);
      beam(b, 4, 0, -4, 7);
    }
    return;
  }
  if (level === 1) {
    if (v === 0) {
      disc(b, 0, 0, 0, 6, 2, HULL2);
      disc(b, 0, 2, 0, 5, 4, HULL);
      disc(b, 0, 3, 0, 5, 1, CYAN);
      disc(b, 0, 6, 0, 6, 1, SILVER);
      disc(b, 0, 7, 0, 3, 5, SILVER2);
      disc(b, 0, 8, 0, 3, 1, VIOLET); disc(b, 0, 10, 0, 3, 1, VIOLET);
      disc(b, 0, 12, 0, 4, 1, SILVER);
      ring(b, 0, 15, 0, 6, 1, 0xffffff, 1);
      beam(b, -1, 13, -1, 3);
      orb(b, 0, 14, 0, 1);
      b.box(-1, 0, 6, 2, 3, 1, CORE);
    } else {
      // stepped wedge habitat
      const tiers: [number, number, number, number, number][] = [[-7, -7, 14, 14, 3], [-6, -6, 11, 11, 3], [-5, -5, 8, 8, 3], [-4, -4, 5, 5, 3]];
      let y = 0;
      tiers.forEach(([x, z, w, d, h], i) => {
        const r = block(b, x, y, z, w, h, d, i % 2 ? HULL : HULL2);
        ribbon(b, r, y + 1, 0.7, i % 2 ? VIOLET : CYAN, 0, 1);
        y += h;
        b.box(x, y, z, w, 1, d, i === 3 ? 0xffffff : SILVER, i === 3 ? 1 : 0);
        y += 1;
      });
      b.box(-3, y, -3, 2, 3, 2, SILVER2); b.box(-3, y + 3, -3, 2, 1, 2, CORE);
    }
    return;
  }
  if (level === 2) {
    if (v === 0) {
      // needle spire threaded through two floating decks
      disc(b, 0, 0, 0, 6, 2, HULL2);
      let y = 2;
      [4, 4, 3, 3, 3, 2, 2].forEach((r, i) => {
        disc(b, 0, y, 0, r, 2, i % 2 ? HULL : SILVER2);
        disc(b, 0, y + 2, 0, r, 1, i % 2 ? CYAN : SILVER);
        y += 3;
      });
      ring(b, 0, 9, 0, 6, 1, 0xffffff, 1, 2);
      ring(b, 0, 18, 0, 5, 1, SILVER, 0, 2);
      ring(b, 0, 19, 0, 5, 1, VIOLET, 0, 1);
      b.box(-1, y, -1, 2, 3, 2, SILVER);
      beam(b, 0, y + 3, 0, 3, CORE);
    } else {
      // twin blades with energy bridges
      disc(b, 0, 0, 0, 7, 2, HULL2);
      const blade = (x: number, h: number): void => {
        hull(b, x, 2, -4, 4, h - 8, 8, CYAN, 3);
        hull(b, x, h - 6, -3, 4, 4, 6, VIOLET, 2);
        b.box(x + 1, h - 2, -2, 2, 3, 4, SILVER);
        b.box(x + 1, h + 1, -1, 2, 2, 2, 0xffffff, 1);
        b.box(x, 2, 4, 4, h - 10, 1, SILVER2);
      };
      blade(-6, 22);
      blade(2, 18);
      for (const y of [8, 14]) { b.box(-2, y, -1, 4, 1, 2, BEAM); }
      orb(b, 0, 10, 0, 2);
    }
    return;
  }
  if (v === 0) {
    // arcology
    hull(b, -7, 0, -7, 14, 6, 14, CYAN, 2, HULL2);
    b.box(-7, 6, -7, 14, 1, 14, SILVER2);
    const mid = hull(b, -5, 7, -5, 10, 10, 10, VIOLET, 3);
    fins(b, mid, 7, 10, SILVER, 3, 0, 1);
    b.box(-6, 17, -6, 12, 1, 12, SILVER);
    hull(b, -4, 18, -4, 7, 8, 7, CYAN, 2);
    b.box(-4, 26, -4, 7, 1, 7, SILVER);
    hull(b, -2, 27, -2, 4, 4, 4, VIOLET, 2, HULL2);
    b.box(-1, 31, -1, 2, 2, 2, SILVER2);
    beam(b, 0, 33, 0, 2, CORE);
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) buttress(b, dx, dz, 8, 20, 2);
    ring(b, 0, 22, 0, 8, 1, 0xffffff, 1);
    ring(b, 0, 29, 0, 5, 1, SILVER);
    b.box(-6, 0, 7, 2, 4, 1, CORE);
  } else {
    // spire whose upper half levitates over its trunk
    disc(b, 0, 0, 0, 7, 3, HULL2);
    ring(b, 0, 3, 0, 7, 1, VIOLET);
    profile(b, 0, 3, 0, [6, 5, 5, 4, 3], 3, (i) => (i % 2 ? HULL : SILVER2));
    ring(b, 0, 11, 0, 5, 1, CYAN);
    disc(b, 0, 18, 0, 2, 1, CORE);
    beam(b, -1, 18, -1, 4); beam(b, 0, 18, 0, 4, CORE);
    profile(b, 0, 21, 0, [1, 2, 3, 5], 1, (i) => (i < 2 ? VIOLET : HULL2));
    profile(b, 0, 25, 0, [5, 4, 3, 2], 2, (i) => (i % 2 ? SILVER : HULL));
    ring(b, 0, 27, 0, 7, 1, 0xffffff, 1);
    b.box(-1, 33, -1, 2, 1, 2, SILVER);
    beam(b, 0, 34, 0, 1, CORE);
    for (const [x, z] of [[-7, 4], [5, -7]]) { b.box(x, 12, z, 2, 7, 2, SILVER2); b.box(x, 19, z, 2, 1, 2, CYAN); beam(b, x, 3, z, 7); }
  }
};

const farm: Gen = (b, { level, variant }) => {
  const [c1, c2] = CROPS[variant % 3];
  const crop = [0xf0d058, GROW, 0xf078c0][variant % 3];
  deck(b, false);
  // lit growing beds on the ground
  for (let i = 0; i < 4; i++) {
    const z = -1 + i * 2 + 1;
    b.box(-8, 0, z, 16, 1, 1, i % 2 ? c2 : c1);
    paint(b, -8, z + 1, 16, 0.4, MAG, 0.05);
  }
  // levitating terraces stacked around a feed beam; only one crop variant builds the tall stack
  const tall = variant % 3 === 0;
  disc(b, -3, 0, -4, 3, 2, HULL);
  beam(b, -4, 2, -5, tall ? 6 + level * 5 : 6 + Math.min(level, 1) * 5);
  const n = 1 + Math.min(level, tall ? 3 : 1);
  const sideY = level >= 2 && tall ? 11 : 6;
  for (let i = 0; i < n; i++) {
    const y = 4 + i * 5, r = i === n - 1 && n > 1 ? 3 : 4;
    disc(b, -3, y, -4, r - 1, 1, CYAN);
    disc(b, -3, y + 1, -4, r, 1, i % 2 ? SILVER2 : SILVER);
    disc(b, -3, y + 2, -4, r - 1, 1, i % 2 ? GROW : crop);
  }
  if (level === 0) { hull(b, 3, 0, -7, 4, 3, 5, CYAN, 2); b.box(3, 3, -7, 4, 1, 5, 0xffffff, 1); }
  else { floater(b, 4, sideY, -4, 3, VIOLET, crop); beam(b, 4, 0, -4, sideY); }
  if (level >= 2 && !tall) { floater(b, 4, 4, 5, level >= 3 ? 3 : 2, CYAN, GROW); beam(b, 4, 0, 5, 4); }
  if (level >= 3) { orb(b, -3, 4 + n * 5, -4, 1); ring(b, -3, 4 + n * 5 + 1, -4, 4, 1, 0xffffff, 1); }
};

const pasture: Gen = (b, { level, variant }) => {
  paint(b, -8, -8, 16, 16, 0x4c9c70);
  for (const [x, z] of [[-8, -8], [-1, -8], [6, -8], [-8, -1], [6, -1], [-8, 6], [-1, 6], [6, 6]]) {
    b.box(x, 0, z, 2, 3, 2, HULL); b.box(x, 3, z, 2, 1, 2, CORE);
  }
  for (const y of [2]) {
    b.box(-6, y, -8, 5, 1, 1, VIOLET); b.box(1, y, -8, 5, 1, 1, VIOLET); b.box(-6, y, 7, 5, 1, 1, VIOLET); b.box(1, y, 7, 5, 1, 1, VIOLET);
    b.box(-8, y, -6, 1, 1, 5, VIOLET); b.box(-8, y, 1, 1, 1, 5, VIOLET); b.box(7, y, -6, 1, 1, 5, VIOLET); b.box(7, y, 1, 1, 1, 5, VIOLET);
  }
  const v = variant % 3;
  const spots: [number, number][] = [[-5, -1], [0, 1], [-4, 3]];
  if (level >= 1) spots.push([1, -5]);
  spots.forEach(([x, z], i) => {
    if (v === 0) sheep(b, x, z, 0, i === 1 ? 0xc8d8f8 : FLEECE[i % 3]);
    else if (v === 1) cow(b, x - 1, z, 0, i % 2 ? 0x5c4c7c : 0xdcd8ec, 0xa8a0c8);
    else horse(b, x, z, 0, i % 2 ? 0xd8e0f0 : 0x6c5c8c, 0x44d4ff);
  });
  disc(b, -3, 0, -4, 3, 2, HULL);
  disc(b, -3, 2, -4, 3, 1, 0xffffff, 1);
  dome(b, -3, 3, -4, 3, SILVER);
  if (level >= 2) { floater(b, -3, 9, -4, 2, CYAN, GROW); beam(b, -4, 6, -5, 3); paint(b, 2, 3, 3, 2, 0x50b8e8, 0.06); }
  if (level >= 3) { floater(b, 4, 7, -4, 3, VIOLET); orb(b, 4, 11, -4, 1); }
};

/** Luminous gene-forged tree. */
function glowTree(b: VoxelBuilder, cx: number, cz: number, h: number, col: number): void {
  b.box(cx - 1, 0, cz - 1, 2, h, 2, 0x58487c);
  crystal(b, cx, h, cz, 2, col, 0, CORE);
}

const lumber_camp: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x3c5c64);
  glowTree(b, -5, -5, 5, 0x40e0c8);
  glowTree(b, 0, -5, 7, 0x58b0ff);
  glowTree(b, -5, 1, 4, 0xb878ff);
  // crate stack of processed biomass
  for (let i = 0; i < 2 + level; i++) {
    const x = -7 + (i % 3) * 3, y = i >= 3 ? 2 : 0;
    b.box(x, y, 5, 2, 2, 2, HULL); b.decal('pz', 7, x, y + 0.5, 2, 1, GROW);
  }
  // hovering harvester with its cutting beam
  const y = 7 + level;
  floater(b, 4, y, 2, 3, CYAN, SILVER);
  b.box(3, y + 3, 1, 2, 2, 2, 0xffffff, 1);
  beam(b, 4, 0, 2, y, CYAN); beam(b, 3, 0, 1, y);
  hull(b, 3, 0, -7, 5, 4, 5, VIOLET, 2);
  b.box(3, 4, -7, 5, 1, 5, SILVER);
  if (level >= 2) { b.box(5, 5, -6, 1, 7, 1, SILVER2); orb(b, 6, 12, -5, 1); }
  if (level >= 3) { glowTree(b, 4, 6, 3, 0x40e0c8); ring(b, 4, y + 5, 2, 3, 1, 0xffffff, 1); }
};

const mine: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x4c4458);
  ring(b, 0, 0, 0, 8, 2, 0x6c607c, 0, 2);
  ring(b, 0, 0, 0, 6, 1, 0x5c5070, 0, 2);
  disc(b, 0, 0, 0, 3, 1, VIOLET);
  disc(b, 0, 1, 0, 1, 1, CORE);
  // tractor beam lifting rock to the collector
  const h = 13 + level * 4;
  b.box(-1, 2, -1, 2, h - 2, 2, BEAM);
  floater(b, 0, h, 0, 5, VIOLET, HULL2);
  disc(b, 0, h + 3, 0, 2, 2, SILVER);
  ring(b, 0, h + 3, 0, 5, 1, 0xffffff, 1);
  for (const [x, y, z, s] of [[-4, 4, 1, 3], [1, 7, -4, 2], [2, 10, 2, 2], [-3, 9, -3, 1]]) {
    b.box(x, y, z, s, Math.max(1, s - 1), s, 0x7c6c84);
    b.decal('pz', z + s, x, y, 1, 1, GOLD);
  }
  for (const [x, z] of [[-7, -7], [5, -7], [-7, 5]]) { b.box(x, 0, z, 2, 5, 2, HULL); b.box(x, 5, z, 2, 1, 2, CYAN); }
  hull(b, 3, 0, 3, 5, 3, 4, CYAN, 2); b.box(3, 3, 3, 5, 1, 4, SILVER2);
  if (level >= 2) b.box(-2, h - 4, 1, 2, 2, 2, GOLD);
  if (level >= 3) { orb(b, 0, h + 5, 0, 2, CYAN); }
};

const dock: Gen = (b, { level }) => {
  waterPatch(b, -8, -8, 16, 16);
  paint(b, -8, -8, 7, 16, PAD, 0.08);
  // landing platform on pylons over the water
  for (const [x, z] of [[-3, -1], [5, -1], [-3, 5], [5, 5]]) b.box(x, 0, z, 1, 3, 1, SILVER2);
  disc(b, 1, 3, 2, 6, 1, HULL);
  ring(b, 1, 4, 2, 6, 1, CYAN);
  disc(b, 1, 4, 2, 4, 1, HULL2);
  starship(b, -4, 6, 0, 10);
  beam(b, 0, 5, 1, 1, CYAN); beam(b, 2, 5, 2, 1, CYAN);
  const h = 8 + level * 3;
  hull(b, -8, 0, -8, 5, h, 5, VIOLET, 3);
  b.box(-8, h, -8, 5, 1, 5, SILVER);
  disc(b, -6, h + 1, -6, 2, 2, CYAN);
  disc(b, -6, h + 3, -6, 2, 1, 0xffffff, 1);
  if (level >= 1) { floater(b, 4, 9, -4, 3, VIOLET); beam(b, 4, 0, -4, 9); }
  if (level >= 2) { starship(b, -2, 13, -6, 8, SILVER2, VIOLET); }
  if (level >= 3) { ring(b, -6, h + 5, -6, 2, 1, GOLD); beam(b, -6, h + 4, -6, 7, CORE); }
  for (const [x, z] of [[7, -8], [7, 7]]) { b.box(x, 0, z, 1, 3, 1, HULL); b.box(x, 4, z, 1, 1, 1, MAG); }
};

const market: Gen = (b, { level }) => {
  deck(b);
  ring(b, 0, 0, 0, 3, 1, SILVER2);
  beam(b, -1, 0, -1, 7 + level * 3, BEAM); beam(b, 0, 0, 0, 7 + level * 3, CORE);
  orb(b, 0, 7 + level * 3, 0, level >= 2 ? 3 : 2, CYAN);
  const stall = (x: number, z: number, i: number): void => {
    b.box(x, 0, z, 5, 2, 4, HULL);
    paint(b, x + 0.5, z + 0.5, 4, 3, i % 2 ? CYAN : MAG, 2.05);
    for (let g = 0; g < 3; g++) b.box(x + g * 2, 2, z + 1 + (g % 2), 1, 1, 1, [GOLD, GROW, CORE][(g + i) % 3]);
    // levitating holo canopy
    b.box(x, 5, z, 5, 1, 4, 0xffffff, 1);
    b.box(x + 1, 6, z + 1, 3, 1, 2, SILVER);
    beam(b, x, 2, z, 3, SILVER2);
  };
  stall(-8, -7, 0);
  stall(3, -7, 1);
  if (level >= 1) stall(-8, 3, 2);
  if (level >= 2) stall(3, 3, 3);
  else { b.box(4, 0, 4, 3, 3, 3, HULL2); b.decal('pz', 7, 4, 1, 3, 1, GOLD); }
  if (level >= 3) { ring(b, 0, 14, 0, 6, 1, 0xffffff, 1); floater(b, 0, 23, 0, 3, VIOLET); beam(b, 0, 20, 0, 3); }
  for (let i = 0; i < 2; i++) person(b, -3 + i * 5, 5 - i * 4, { body: SILVER, hat: 0xffffff, hatTint: 1, head: SKIN, legs: 1 });
};

const workshop: Gen = (b, { level }) => {
  deck(b, false);
  disc(b, 0, 0, 0, 7, 3, HULL2);
  ring(b, 0, 3, 0, 7, 1, CYAN);
  disc(b, 0, 3, 0, 4, 2, HULL);
  disc(b, 0, 5, 0, 3, 1, 0xffffff, 1);
  beam(b, -1, 6, -1, 3); beam(b, 0, 6, 0, 3, CORE);
  const y = orb(b, 0, 8, 0, level >= 2 ? 4 : 3, MAG);
  ring(b, 0, 10, 0, 7, 2, SILVER, 0, 2);
  ring(b, 0, 12, 0, 7, 1, VIOLET);
  // forge arms reaching over the core
  for (const [x, z] of [[-7, -2], [-2, -7]]) {
    b.box(x, 3, z, 2, 6 + level * 2, 2, HULL);
    b.box(x, 9 + level * 2, z, 2, 1, 2, CYAN);
  }
  hull(b, 3, 0, 4, 5, 5, 4, VIOLET, 2);
  b.box(3, 5, 4, 5, 1, 4, SILVER);
  if (level >= 1) { for (const [x, z] of [[-8, 4], [-5, 6]]) { b.box(x, 0, z, 2, 2, 2, SILVER2); b.decal('pz', z + 2, x, 0.5, 2, 1, GOLD); } }
  if (level >= 2) ring(b, 0, y + 2, 0, 4, 1, 0xffffff, 1);
  if (level >= 3) { beam(b, 0, y + 3, 0, 8, CORE); floater(b, 0, y + 11, 0, 3, VIOLET); }
};

const granary: Gen = (b, { level }) => {
  deck(b);
  const n = 1 + Math.min(level, 3);
  const spots: [number, number][] = [[-4, -4], [4, -3], [-3, 4], [4, 4]];
  for (let i = 0; i < n; i++) {
    const [cx, cz] = spots[i];
    const h = 8 + (level >= 3 ? 3 : 0) - i;
    disc(b, cx, 0, cz, 3, 1, SILVER2);
    disc(b, cx, 1, cz, 3, h, HULL);
    for (let y = 3; y < h; y += 3) disc(b, cx, y, cz, 3, 1, GROW);
    // floating stasis lid
    disc(b, cx, h + 1, cz, 1, 1, CORE);
    disc(b, cx, h + 3, cz, 3, 1, 0xffffff, 1);
    dome(b, cx, h + 4, cz, 2, SILVER);
  }
  if (level === 0) { for (const [x, z] of [[3, 3], [3, -6], [-6, 3]]) { b.box(x, 0, z, 3, 2, 3, HULL2); b.decal('pz', z + 3, x, 0.5, 3, 1, CYAN); } }
  if (level >= 2) { ring(b, 0, 17, 0, 6, 1, SILVER); orb(b, 0, 16, 0, 2, CYAN); }
};

/** Four leaning shards around the centre. */
function shards(b: VoxelBuilder, reach: number, h: number, y = 0): void {
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    for (let i = 0; i < 3; i++) {
      const o = reach - i;
      b.box(dx > 0 ? o - 1 : -o, y + Math.round((i * h) / 3), dz > 0 ? o - 1 : -o, 1, Math.ceil(h / 3), 1, i === 2 ? 0xffffff : SILVER, i === 2 ? 1 : 0);
    }
  }
}

const shrine: Gen = (b, { level }) => {
  deck(b, false);
  disc(b, 0, 0, 0, 7, 1, HULL2);
  ring(b, 0, 1, 0, 7, 1, VIOLET);
  disc(b, 0, 1, 0, 5, 1, HULL);
  disc(b, 0, 2, 0, 3, 1, SILVER);
  disc(b, 0, 3, 0, 2, 1, CORE);
  beam(b, -1, 4, -1, 3);
  const r = level >= 2 ? 3 : 2;
  const top = crystal(b, 0, 7, 0, r, 0xffffff, 1, CORE, 2);
  shards(b, 7, 6 + level * 2);
  if (level >= 2) ring(b, 0, 7 + r * 2, 0, 6, 1, SILVER);
  if (level >= 3) { orb(b, 0, top + 3, 0, 1); ring(b, 0, top + 3, 0, 3, 1, GOLD); }
};

/** Stepped energy ziggurat lifting a great crystal into the sky. */
function starTemple(b: VoxelBuilder, level: number): void {
  const tiers: [number, number][] = [[14, 3], [10, 3], [6, 3]];
  let y = 0;
  tiers.forEach(([w, h], i) => {
    const r = block(b, -w / 2, y, -w / 2, w, h, w, i % 2 ? HULL : HULL2);
    ribbon(b, r, y + h - 1, 0.6, VIOLET, 0, 1);
    onFace(b, r, 'pz', w / 2 - 1, y, 2, h, CORE, 0, 1);
    onFace(b, r, 'px', w / 2 - 1, y, 2, h, CYAN, 0, 1);
    y += h;
    paint(b, -w / 2, -w / 2, w, w, SILVER2, y + 0.02);
    for (const [x, z] of [[-w / 2, -w / 2], [w / 2 - 1, -w / 2], [-w / 2, w / 2 - 1], [w / 2 - 1, w / 2 - 1]]) b.box(x, y, z, 1, 2, 1, 0xffffff, 1);
  });
  const gap = 3 + level;
  beam(b, -1, y, -1, gap + 1); beam(b, 0, y, 0, gap + 1, CORE);
  const r = level >= 2 ? 3 : 2;
  const top = crystal(b, 0, y + gap, 0, r, 0xffffff, 1, CORE, 2);
  ring(b, 0, y + gap + r * 2, 0, r + 4, 1, SILVER);
  if (level >= 2) { ring(b, 0, top + 1, 0, 4, 1, VIOLET); beam(b, 0, top, 0, 3, CORE); }
  if (level >= 3) { orb(b, 0, top + 3, 0, 1); for (const [x, z] of [[-8, 5], [6, -8]]) { b.box(x, 9, z, 2, 9, 2, SILVER); b.box(x, 18, z, 2, 1, 2, MAG); beam(b, x, 0, z, 7); } }
}

const temple: Gen = (b, { level }) => {
  deck(b);
  starTemple(b, level);
};

const palace: Gen = (b, { level }) => {
  deck(b);
  if (level === 0) {
    disc(b, 0, 0, -1, 7, 2, HULL2);
    disc(b, 0, 2, -1, 6, 3, HULL);
    disc(b, 0, 3, -1, 6, 1, CYAN);
    disc(b, 0, 5, -1, 6, 1, 0xffffff, 1);
    const t = dome(b, 0, 6, -1, 5, SILVER);
    b.box(-1, t, -2, 2, 6, 2, SILVER2);
    orb(b, 0, t + 7, -1, 1);
    b.box(-2, 0, 5, 4, 4, 1, CORE);
    return;
  }
  hull(b, -6, 0, -7, 12, 4, 11, CYAN, 2, HULL2);
  b.box(-6, 4, -7, 12, 1, 11, SILVER);
  b.box(-2, 0, 4, 4, 3, 1, CORE);
  const h = [0, 11, 15, 18][level];
  const core = hull(b, -3, 5, -5, 6, h, 6, VIOLET, 3);
  fins(b, core, 5, h, SILVER, 3, 0, 1, 2);
  b.box(-4, 5 + h, -6, 8, 1, 8, SILVER);
  hull(b, -2, 6 + h, -4, 4, 4, 4, CYAN, 2);
  b.box(-1, 10 + h, -3, 2, 3, 2, SILVER);
  beam(b, 0, 13 + h, -2, level >= 3 ? 3 : 2, GOLD);
  b.box(-3, 5, 1, 1, h - 2, 1, 0xffffff, 1); b.box(2, 5, 1, 1, h - 2, 1, 0xffffff, 1);
  const wing = (x: number, z: number, wh: number): void => {
    hull(b, x, 0, z, 3, wh, 3, CYAN, 3);
    b.box(x, wh, z, 3, 1, 3, SILVER);
    b.box(x + 1, wh + 1, z + 1, 1, 3, 1, 0xffffff, 1);
    b.box(x + 1, wh + 4, z + 1, 1, 1, 1, CORE);
  };
  if (level === 1) { wing(-8, -4, 8); wing(5, -4, 8); }
  else { wing(-8, -7, 12); wing(5, -7, 12); wing(-8, 2, 9); }
  if (level >= 2) ring(b, 0, 5 + h - 2, -2, 6, 1, 0xffffff, 1);
  if (level >= 3) {
    ring(b, 0, 27, -2, 6, 1, GOLD);
    ring(b, 0, 14, -2, 6, 1, SILVER);
    floater(b, 5, 21, 3, 3, VIOLET); beam(b, 5, 4, 3, 17);
  }
};

const fort: Gen = (b, { level }) => {
  deck(b, false);
  const h = 3 + Math.min(level, 2);
  // angled bastion walls with a force strip along the top
  for (const [x, z, w, d] of [[-5, -8, 10, 2], [-5, 6, 3, 2], [2, 6, 3, 2], [-8, -5, 2, 10], [6, -5, 2, 10]]) {
    const r = block(b, x, 0, z, w, h, d, HULL);
    ribbon(b, r, h - 1.5, 0.7, VIOLET);
    b.box(x, h, z, w, 1, d, 0xffffff, 1);
  }
  for (const [x, z] of [[-8, -8], [4, -8], [-8, 4], [4, 4]]) {
    b.box(x, 0, z, 4, h + 2, 4, HULL2);
    b.box(x + 1, h + 2, z + 1, 2, 2, 2, SILVER);
    b.box(x + 1, h + 4, z + 1, 2, 1, 2, CYAN);
  }
  hull(b, -4, 0, -4, 8, h + 2, 8, CYAN, 2);
  disc(b, 0, h + 2, 0, 4, 2, SILVER2);
  // plasma cannon
  b.box(-2, h + 4, -2, 4, 2, 4, HULL2);
  b.box(2, h + 4, -1, 5, 1, 2, SILVER); b.box(7, h + 4, -1, 1, 1, 2, MAG);
  if (level >= 1) { b.box(-1, h + 6, -1, 2, 5 + level, 2, SILVER); orb(b, 0, h + 11 + level, 0, level >= 2 ? 2 : 1, MAG); }
  if (level >= 2) ring(b, 0, h + 10, 0, 7, 1, CYAN);
  if (level >= 3) { ring(b, 0, h + 14, 0, 6, 1, VIOLET); ring(b, 0, h + 17, 0, 3, 1, CYAN); floater(b, -5, 18, -5, 3, VIOLET, HULL2); }
};

const barracks: Gen = (b, { level }) => {
  deck(b, false);
  // hangar
  b.box(-8, 0, -8, 9, 4, 8, HULL);
  b.box(-7, 4, -8, 7, 1, 8, SILVER2); b.box(-6, 5, -8, 5, 1, 8, SILVER); b.box(-5, 6, -8, 3, 1, 8, 0xffffff, 1);
  b.decal('pz', 0, -7, 0, 7, 3.5, 0x14162a);
  b.box(-7, 3, -1, 7, 1, 1, CYAN);
  // landing pad with a starfighter
  disc(b, 1, 0, 3, 5, 1, HULL2);
  ring(b, 1, 1, 3, 5, 1, CYAN);
  starship(b, -3, 3, 1, 9, SILVER);
  beam(b, 0, 1, 2, 2, CYAN); beam(b, 2, 1, 3, 2, CYAN);
  // control spire
  const h = 8 + level * 3;
  b.box(4, 0, -7, 3, h, 3, SILVER2);
  disc(b, 5, h, -5, 3, 2, VIOLET);
  disc(b, 5, h + 2, -5, 3, 1, 0xffffff, 1);
  beam(b, 5, h + 3, -6, 3, CORE);
  if (level >= 2) starship(b, -6, 11, -5, 8, SILVER2, VIOLET);
  if (level >= 3) { starship(b, -1, 17, 1, 8, SILVER, MAG); ring(b, 5, h + 5, -5, 3, 1, CYAN); }
  else for (let i = 0; i <= Math.min(level, 1); i++) person(b, -7 + i * 3, 3, { body: HULL, hat: SILVER, head: SKIN, legs: 1 });
};

const library: Gen = (b, { level }) => {
  deck(b);
  disc(b, 0, 0, 0, 7, 2, HULL);
  ring(b, 0, 2, 0, 7, 1, SILVER);
  disc(b, 0, 2, 0, 3, 1, CYAN);
  beam(b, -1, 3, -1, 4); beam(b, 0, 3, 0, 4, CORE);
  // the floating black archive cube
  const s = [6, 8, 10, 10][level];
  const y = 7;
  const r = block(b, -s / 2, y, -s / 2, s, s, s, 0x16182c);
  for (const side of ['pz', 'px', 'nz', 'nx'] as const) {
    for (let i = 0; i < s - 2; i += 2) {
      onFace(b, r, side, 1 + ((i * 3) % (s - 4)), y + 1 + i, 2 + (i % 3), 0.6, i % 4 ? CYAN : VIOLET);
    }
  }
  b.box(-s / 2, y + s, -s / 2, s, 1, s, SILVER2);
  paint(b, -s / 2 + 1, -s / 2 + 1, s - 2, s - 2, 0x16182c, y + s + 1.05);
  paint(b, -1, -s / 2 + 1, 2, s - 2, CYAN, y + s + 1.1);
  if (level >= 1) ring(b, 0, y + Math.floor(s / 2), 0, 8, 1, 0xffffff, 1);
  if (level >= 2) { for (const [x, z] of [[-8, 5], [6, -8], [6, 6]]) { b.box(x, 2, z, 2, 6, 2, SILVER); b.box(x, 8, z, 2, 1, 2, CYAN); } }
  if (level >= 3) { crystal(b, 0, y + s + 4, 0, 3, VIOLET, 0, CORE); ring(b, 0, y + s + 7, 0, 5, 1, SILVER); }
};

/** Upright ring in the ZY plane (companion of hoop). */
function hoopZ(b: VoxelBuilder, x: number, cy: number, rad: number, col: number): void {
  const c = Math.max(1, Math.floor(rad * 0.45));
  const m = rad - c;
  b.box(x, cy - rad, -m, 1, 1, 2 * m, col);
  b.box(x, cy + rad - 1, -m, 1, 1, 2 * m, col);
  b.box(x, cy - m, -rad, 1, 2 * m, 1, col);
  b.box(x, cy - m, rad - 1, 1, 2 * m, 1, col);
  for (let k = 0; k < c - 1; k++) {
    for (const sz of [-1, 1]) for (const sy of [-1, 1]) {
      b.box(x, sy > 0 ? cy + rad - 2 - k : cy - rad + 1 + k, sz > 0 ? m + k : -m - k - 1, 1, 1, 1, col);
    }
  }
}

const monument: Gen = (b, { variant }) => {
  deck(b, false);
  switch (variant % 6) {
    case 0: { // star gate
      b.box(-7, 0, -4, 14, 2, 8, HULL2);
      for (let i = 0; i < 3; i++) b.box(-5, 0, 4 + i, 10, 2 - i, 1, HULL);
      b.box(-6, 2, -2, 3, 3, 4, HULL); b.box(3, 2, -2, 3, 3, 4, HULL);
      hoop(b, 0, 12, -1, 8, 2, SILVER);
      hoop(b, 0, 12, 0, 7, 1, 0xffffff, 1);
      // rippling event horizon
      for (const [w, h, col] of [[12, 6, VIOLET], [10, 10, VIOLET], [6, 12, VIOLET]]) b.box(-w / 2, 12 - h / 2, -1, w, h, 1, col);
      b.decal('pz', 0, -3, 9, 6, 6, CYAN); b.decal('pz', 0.06, -1.5, 10.5, 3, 3, CORE);
      b.decal('nz', -1, -3, 9, 6, 6, CYAN); b.decal('nz', -1.06, -1.5, 10.5, 3, 3, CORE);
      for (const x of [-4, 3]) b.box(x, 20, -1, 1, 3, 2, GOLD);
      break;
    }
    case 1: { // orrery of floating worlds
      disc(b, 0, 0, 0, 7, 2, HULL2);
      disc(b, 0, 2, 0, 2, 4, SILVER2);
      beam(b, 0, 6, 0, 8);
      orb(b, 0, 14, 0, 4, GOLD, 0xfff4c0);
      ring(b, 0, 17, 0, 8, 1, SILVER);
      ring(b, 0, 11, 0, 6, 1, VIOLET);
      orb(b, 6, 18, 4, 2, CYAN);
      orb(b, -5, 9, 4, 1, MAG, MAG);
      orb(b, -4, 25, -4, 2, GROW);
      b.box(4, 25, 1, 2, 2, 2, 0xffffff, 1);
      break;
    }
    case 2: { // colony ship on its launch cradle
      disc(b, 0, 0, 0, 7, 2, HULL2);
      ring(b, 0, 2, 0, 7, 1, CYAN);
      for (const [x, z] of [[-6, -1], [4, -1], [-1, -6], [-1, 4]]) { b.box(x, 2, z, 2, 9, 2, 0xffffff, 1); b.box(x < -1 ? x + 2 : x > -1 ? x - 2 : x, 6, z < -1 ? z + 2 : z > -1 ? z - 2 : z, 2, 2, 2, HULL); }
      disc(b, 0, 4, 0, 2, 2, VIOLET);
      profile(b, 0, 6, 0, [3, 4, 4, 4, 3, 3, 3, 2, 2], 3, (i) => (i === 2 || i === 5 ? HULL : SILVER));
      ring(b, 0, 13, 0, 5, 2, HULL, 0, 1);
      ring(b, 0, 15, 0, 5, 1, CYAN);
      b.box(-1, 33, -1, 2, 1, 2, SILVER2);
      beam(b, 0, 34, 0, 1, GOLD);
      break;
    }
    case 3: { // captured star inside its lattice
      disc(b, 0, 0, 0, 6, 2, HULL);
      b.box(-2, 2, -2, 4, 5, 4, HULL2);
      beam(b, -1, 7, -1, 5); beam(b, 0, 7, 0, 5, CORE);
      orb(b, 0, 15, 0, 4, GOLD, 0xfff8d8);
      hoop(b, 0, 18, -1, 8, 1, SILVER);
      hoopZ(b, 0, 18, 7, 0xaab0d8);
      ring(b, 0, 18, 0, 8, 1, 0xffffff, 1);
      beam(b, 0, 26, 0, 4, GOLD);
      break;
    }
    case 4: { // obelisk of levitating segments
      disc(b, 0, 0, 0, 7, 1, HULL2); ring(b, 0, 1, 0, 6, 1, VIOLET);
      b.box(-3, 1, -3, 6, 6, 6, HULL);
      const segs: [number, number, number][] = [[9, 6, 5], [16, 4, 5], [23, 4, 4], [29, 2, 4]];
      segs.forEach(([y, w, h], i) => {
        const r = block(b, -w / 2, y, -w / 2, w, h, w, i % 2 ? HULL2 : HULL);
        onFace(b, r, 'pz', w / 2 - 0.5, y + 0.5, 1, h - 1, CORE); onFace(b, r, 'px', w / 2 - 0.5, y + 0.5, 1, h - 1, CYAN);
        b.box(-w / 2, y + h, -w / 2, w, 1, w, i === 1 ? 0xffffff : SILVER, i === 1 ? 1 : 0);
      });
      for (const y of [7, 14, 21, 28]) beam(b, 0, y, 0, y === 28 ? 1 : 2);
      beam(b, 0, 34, 0, 1, GOLD);
      shards(b, 7, 9, 1);
      break;
    }
    default: { // orbital elevator and its low station
      disc(b, 0, 0, 0, 7, 2, HULL);
      ring(b, 0, 2, 0, 7, 1, CYAN);
      profile(b, 0, 2, 0, [4, 3, 2], 3, (i) => (i % 2 ? SILVER : SILVER2));
      b.box(-1, 11, -1, 2, 24, 2, BEAM);
      floater(b, 0, 20, 0, 7, VIOLET);
      disc(b, 0, 23, 0, 3, 2, CYAN);
      ring(b, 0, 27, 0, 5, 1, 0xffffff, 1);
      b.box(-2, 13, -2, 4, 3, 4, GOLD);
      starship(b, -7, 25, 2, 8, SILVER);
      break;
    }
  }
};

const tomb: Gen = (b, { variant }) => {
  deck(b, false);
  switch (variant % 3) {
    case 0: { // memorial monolith
      disc(b, 0, 0, 0, 7, 1, HULL2); ring(b, 0, 1, 0, 6, 1, CYAN);
      const r = block(b, -3, 3, -2, 6, 12, 3, 0x14162a);
      for (let y = 5; y < 14; y += 2) onFace(b, r, 'pz', 1 + (y % 3), y, 3, 0.6, y % 4 === 1 ? CYAN : BEAM);
      b.box(-3, 15, -2, 6, 1, 3, 0xffffff, 1);
      disc(b, 0, 1, 0, 2, 1, CORE);
      for (const [x, z] of [[-7, 3], [5, 3]]) { b.box(x, 1, z, 2, 3, 2, SILVER2); orb(b, x + 1, 5, z + 1, 1); }
      break;
    }
    case 1: { // stasis vaults
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const x = -7 + i * 5, z = -6 + j * 8;
        b.box(x, 0, z, 4, 2, 5, HULL);
        b.box(x + 1, 2, z + 1, 2, 1, 3, (i + j) % 2 ? CYAN : BEAM);
        b.box(x, 2, z, 4, 1, 1, SILVER); b.box(x + 1, 0, z + 5, 2, 1, 1, 0xffffff, 1);
      }
      b.box(-1, 0, -2, 2, 7, 2, SILVER2); orb(b, 0, 8, -1, 2, CYAN);
      break;
    }
    default: { // floating sarcophagus under a silver arch
      disc(b, 0, 0, 0, 6, 2, HULL2);
      disc(b, 0, 2, 0, 3, 1, VIOLET);
      b.box(-4, 5, -2, 8, 2, 4, SILVER);
      b.box(-3, 7, -1, 6, 1, 2, 0xffffff, 1);
      beam(b, -2, 3, 0, 2); beam(b, 1, 3, 0, 2);
      hoop(b, 0, 8, -4, 7, 1, SILVER2);
      b.box(-1, 15, -4, 2, 1, 1, GOLD);
      break;
    }
  }
};

const tower: Gen = (b, { level }) => {
  deck(b, level < 2);
  disc(b, 0, 0, 0, level >= 2 ? 6 : 4, 2, HULL2);
  ring(b, 0, 2, 0, level >= 2 ? 6 : 4, 1, VIOLET);
  const h = [8, 14, 21, 27][level];
  disc(b, 0, 2, 0, 2, Math.floor(h / 2), HULL);
  b.box(-1, 2 + Math.floor(h / 2), -1, 2, h - Math.floor(h / 2), 2, SILVER);
  b.box(-1, 3, 2, 2, Math.floor(h / 2) - 2, 1, CYAN);
  ring(b, 0, h - 1, 0, 3 + Math.min(level, 2), 1, 0xffffff, 1);
  if (level >= 1) ring(b, 0, Math.floor(h / 2) + 2, 0, 5, 1, SILVER);
  if (level >= 2) shards(b, 6, 9, 2);
  if (level >= 3) { floater(b, 0, 19, 0, 5, VIOLET, HULL2); ring(b, 0, 24, 0, 6, 1, CYAN); }
  crystal(b, 0, h + 3, 0, level >= 3 ? 2 : 1, VIOLET, 0, CORE);
  beam(b, 0, h, 0, 3, CORE);
};

const holy_site: Gen = (b, { level }) => {
  deck(b, false);
  if (level === 0) {
    ring(b, 0, 0, 0, 7, 1, VIOLET);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.round(Math.cos(a) * 6) - 1, z = Math.round(Math.sin(a) * 6) - 1;
      const y = 3 + (i % 3) * 2;
      b.box(x, 0, z, 2, 1, 2, HULL);
      b.box(x, y, z, 2, 6, 2, i % 2 ? SILVER : HULL);
      b.box(x, y + 6, z, 2, 1, 2, 0xffffff, 1);
    }
    disc(b, 0, 0, 0, 3, 1, CORE);
    beam(b, 0, 1, 0, 6);
    const t = crystal(b, 0, 7, 0, 3, 0xffffff, 1, CORE, 2);
    ring(b, 0, t + 2, 0, 3, 1, GOLD);
    return;
  }
  disc(b, 0, 0, 0, 8, 1, SILVER2);
  b.oy = 1;
  starTemple(b, Math.min(3, level));
  b.oy = 0;
  for (let i = 0; i < level + 1; i++) {
    const [x, z] = [[-8, -2], [-2, 6], [6, -2], [-2, -8]][i];
    b.box(x, 5, z, 2, 6, 2, SILVER); b.box(x, 11, z, 2, 1, 2, 0xffffff, 1); beam(b, x, 1, z, 3);
  }
};

const ruin: Gen = (b, { variant }) => {
  paint(b, -7, -7, 14, 14, 0x3c3a4c);
  const WRECK = 0x6c7090, BURNT = 0x24222e;
  const scrap = (x: number, z: number, y = 0): void => { b.box(x, y, z, 1 + ((x + z) & 1), 1, 1 + ((x * z) & 1), WRECK); };
  switch (variant % 3) {
    case 0: { // crashed starship
      paint(b, -7, -2, 14, 7, BURNT, 0.05);
      for (let i = 0; i < 5; i++) b.box(-7 + i * 2, i, -2, 3, 3, 4, i % 2 ? WRECK : 0x7c80a0);
      b.box(-6, 0, -5, 4, 1, 3, WRECK); b.box(-6, 0, 2, 5, 2, 3, WRECK);
      b.box(-7, 3, -1, 1, 4, 1, WRECK);
      b.box(4, 0, 0, 4, 3, 3, WRECK); b.box(7, 3, 1, 1, 1, 1, BURNT);
      b.box(-6, 1, -1, 1, 1, 2, 0xb85cf0);
      scrap(1, 5); scrap(3, -5); scrap(-3, 6); scrap(5, 4); scrap(0, -6);
      break;
    }
    case 1: { // shattered halo and spire
      disc(b, -3, 0, -3, 3, 7, WRECK); b.box(-5, 7, -5, 2, 4, 2, WRECK); b.box(-2, 7, -4, 2, 2, 2, BURNT);
      b.box(-6, 0, 4, 10, 1, 2, WRECK); b.box(4, 0, 1, 2, 3, 4, WRECK); b.box(5, 0, -5, 2, 6, 2, WRECK);
      b.box(3, 5, -5, 2, 1, 2, WRECK);
      b.box(1, 0, -1, 3, 1, 3, BURNT); b.box(2, 1, 0, 1, 1, 1, 0xb85cf0);
      scrap(-6, 1); scrap(1, 6); scrap(6, 6); scrap(1, -6); scrap(-3, -3, 7);
      break;
    }
    default: { // dead core in its crater
      ring(b, 0, 0, 0, 7, 2, WRECK, 0, 2);
      ring(b, 0, 2, 0, 7, 1, BURNT, 0, 1);
      disc(b, 0, 0, 0, 4, 1, BURNT);
      crystal(b, 0, 1, 0, 2, 0x5c4c84, 0, 0xb85cf0);
      b.box(-6, 0, -6, 2, 9, 2, WRECK); b.box(4, 0, -6, 2, 4, 2, WRECK); b.box(-6, 0, 4, 2, 5, 2, WRECK);
      b.box(3, 3, 3, 3, 1, 2, WRECK);
      scrap(-2, 4); scrap(5, 0); scrap(-4, -1); scrap(1, -5);
      break;
    }
  }
};

const banner: Gen = (b, { variant }) => {
  disc(b, 0, 0, 0, 3, 2, HULL);
  ring(b, 0, 2, 0, 3, 1, CYAN);
  b.box(-1, 2, -1, 2, 2, 2, CORE);
  beam(b, 0, 4, 0, 9);
  // the standard floats free of its emitter
  const w = variant % 2 === 0 ? 7 : 5;
  const x = -Math.floor(w / 2);
  b.box(x, 13, 0, w, 7, 1, 0xffffff, 1);
  b.box(x, 21, 0, w, 1, 1, SILVER);
  b.box(x, 11, 0, w, 1, 1, SILVER);
  b.decal('pz', 1, x + 1, 16, w - 2, 1, CORE); b.decal('nz', 0, x + 1, 16, w - 2, 1, CORE);
  b.decal('pz', 1, -1, 14, 2, 1, GOLD); b.decal('nz', 0, -1, 14, 2, 1, GOLD);
  b.box(0, 23, 0, 1, 2, 1, MAG);
};

export const STELLAR: EraSet = {
  house, farm, pasture, lumber_camp, mine, dock, market, workshop, granary, shrine, temple, palace,
  fort, barracks, library, monument, tomb, tower, holy_site, ruin, banner,
};

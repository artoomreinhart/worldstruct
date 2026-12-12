// Trees, plants, rocks and resource markers.
import type { ModelKind } from '../contract';
import type { Gen } from './kit';
import type { VoxelBuilder } from './builder';
import { mulberry } from './builder';
import { disc } from './shapes';
import { bear as _bear, deer, horse } from './animals';

const TRUNK = 0x6b4a2a, TRUNK2 = 0x5a3d22;
const OAKS: [number, number, number][] = [
  [0x205b3e, 0x348052, 0x75b24d], [0x3e6b35, 0x76a339, 0xa7c950],
  [0x175345, 0x2b7b56, 0x5baa54], [0x306034, 0x5a9c47, 0x8dc242],
];
const PINE: [number, number, number] = [0x17473f, 0x2a7157, 0x519651];

/** Stacked discs; layers = radii bottom->top, each `lh` high. Colours: dark underside, mid, light top. */
function canopy(b: VoxelBuilder, cx: number, cz: number, y: number, layers: number[], cols: [number, number, number], lh = 1, rnd?: () => number): number {
  const n = layers.length;
  for (let i = 0; i < n; i++) {
    const c = i === 0 ? cols[0] : i < n * 0.55 ? cols[1] : cols[2];
    disc(b, cx, y + i * lh, cz, layers[i], lh, c);
  }
  if (rnd) {
    // pixel-texture highlights on the upper layers
    for (let k = 0; k < 6; k++) {
      const i = Math.floor(n * 0.4 + rnd() * n * 0.6);
      const r = Math.max(1, layers[Math.min(i, n - 1)] - 1);
      const dx = Math.round((rnd() - 0.5) * 2 * r), dz = Math.round((rnd() - 0.5) * 2 * r);
      b.decal('py', y + (i + 1) * lh, cx + dx, cz + dz, 1, 1, k % 2 ? cols[2] : cols[0]);
    }
  }
  return y + n * lh;
}

const tree_oak: Gen = (b, { variant }) => {
  const r = mulberry(41 + variant);
  const OAK = OAKS[variant % 4];
  switch (variant % 4) {
    case 0:
      b.box(-1, 0, -1, 2, 5, 2, TRUNK); b.box(-1, 0, -1, 1, 5, 1, TRUNK2);
      canopy(b, 0, 0, 4, [3, 4, 4, 3, 2], OAK, 1, r);
      b.box(-3, 7, -2, 4, 3, 4, OAK[2]);
      b.box(1, 5, 2, 3, 3, 3, OAK[1]);
      break;
    case 1:
      b.box(-1, 0, -1, 2, 4, 2, TRUNK);
      canopy(b, 0, 0, 3, [4, 5, 4, 3], OAK, 1, r);
      b.box(-1, 6, -4, 4, 2, 4, OAK[2]);
      b.box(-4, 5, 1, 3, 2, 3, OAK[2]);
      break;
    case 2:
      b.box(-1, 0, -1, 2, 7, 2, TRUNK);
      canopy(b, 0, 0, 5, [2, 3, 3, 2, 1], OAK, 2, r);
      break;
    default:
      b.box(-2, 0, -1, 2, 5, 2, TRUNK); b.box(1, 0, 0, 2, 4, 2, TRUNK2);
      canopy(b, -2, -1, 5, [2, 3, 3, 2, 1], OAK, 1, r);
      canopy(b, 2, 1, 4, [3, 4, 4, 3, 2], OAK, 1, r);
      break;
  }
};

const tree_pine: Gen = (b, { variant }) => {
  const tiers = (n: number, base: number, y0: number, th: number, snow = false) => {
    let y = y0;
    for (let i = 0; i < n; i++) {
      const rad = Math.max(1, base - i);
      const c = i < n / 3 ? PINE[0] : i < (2 * n) / 3 ? PINE[1] : PINE[2];
      disc(b, 0, y, 0, rad, th, c);
      if (snow && rad > 1) b.decal('py', y + th, -rad + 1, -rad + 1, 2 * rad - 2, 2 * rad - 2, 0xf4f8fc);
      y += th;
    }
    b.box(0, y, 0, 1, 2, 1, PINE[2]);
    return y + 2;
  };
  switch (variant % 4) {
    case 0: b.box(-1, 0, -1, 2, 3, 2, TRUNK2); tiers(5, 4, 2, 2); break;
    case 1: b.box(-1, 0, -1, 2, 3, 2, TRUNK2); tiers(7, 4, 2, 2); break;
    case 2: b.box(0, 0, 0, 1, 2, 1, TRUNK2); tiers(4, 3, 1, 2); break;
    default: b.box(-1, 0, -1, 2, 3, 2, TRUNK2); tiers(5, 4, 2, 2, true); break;
  }
};

const tree_palm: Gen = (b, { variant }) => {
  const FR: [number, number] = [0x3f9a3a, 0x68c04a];
  const palm = (ox: number, oz: number, h: number, lean: number) => {
    b.box(ox, 0, oz, 2, 3, 2, TRUNK);
    b.box(ox + lean, 3, oz, 2, Math.floor(h / 2) - 1, 2, 0x7a5a32);
    const tx = ox + lean * 2;
    b.box(tx, h - 2, oz, 2, h - 2 > 3 ? 3 : 2, 2, TRUNK);
    const ty = h + 1;
    b.box(tx - 4, ty, oz, 10, 1, 2, FR[0]);
    b.box(tx, ty, oz - 4, 2, 1, 10, FR[0]);
    b.box(tx - 3, ty + 1, oz, 8, 1, 2, FR[1]);
    b.box(tx, ty + 1, oz - 3, 2, 1, 8, FR[1]);
    b.box(tx - 5, ty - 1, oz, 1, 1, 2, FR[0]); b.box(tx + 6, ty - 1, oz, 1, 1, 2, FR[0]);
    b.box(tx, ty - 1, oz - 5, 2, 1, 1, FR[0]); b.box(tx, ty - 1, oz + 6, 2, 1, 1, FR[0]);
    b.box(tx, ty + 2, oz, 2, 1, 2, FR[1]);
    b.box(tx - 1, ty - 1, oz, 1, 1, 1, 0x5a3a1a); b.box(tx + 2, ty - 1, oz + 1, 1, 1, 1, 0x5a3a1a);
  };
  if (variant % 3 === 0) palm(-2, -1, 9, 1);
  else if (variant % 3 === 1) palm(-1, -1, 12, 0);
  else { palm(-5, -3, 7, 1); palm(1, 1, 9, -1); }
};

const tree_jungle: Gen = (b, { variant }) => {
  const J: [number, number, number] = [0x1f5a2a, 0x2f8a34, 0x58b040];
  const r = mulberry(7 + variant);
  b.box(-2, 0, -2, 4, 2, 4, TRUNK2); // buttress
  b.box(-1, 2, -1, 2, 10, 2, TRUNK);
  switch (variant % 3) {
    case 0:
      canopy(b, 0, 0, 8, [4, 5, 5, 4], J, 1, r);
      canopy(b, 0, 0, 13, [3, 4, 3, 2], J, 1, r);
      break;
    case 1:
      b.box(-1, 12, -1, 2, 4, 2, TRUNK);
      canopy(b, 0, 0, 11, [5, 6, 6, 5, 3], J, 1, r);
      canopy(b, 0, 0, 16, [2, 2], J, 1, r);
      break;
    default:
      canopy(b, -2, 0, 9, [3, 4, 4, 3], J, 1, r);
      canopy(b, 3, 2, 11, [3, 4, 4, 3, 2], J, 1, r);
      break;
  }
  // hanging vines
  for (const [x, z, h] of [[-4, 1, 4], [4, -2, 5], [2, 4, 3], [-3, -4, 4]]) b.box(x, 8 - Math.min(h, 4) + 4, z, 1, h, 1, 0x3f9a3a);
};

const tree_savanna: Gen = (b, { variant }) => {
  const A: [number, number, number] = [0x6a8a2c, 0x8aa83a, 0xa8c24a];
  const v = variant % 3;
  const th = [5, 6, 4][v];
  b.box(0, 0, 0, 1, 3, 1, TRUNK);
  b.box(1, 2, 0, 1, th - 1, 1, TRUNK);
  b.box(-1, th, 0, 1, 1, 1, TRUNK);
  const cx = 1, cz = 0;
  disc(b, cx, th, cz, [5, 6, 4][v], 1, A[0]);
  disc(b, cx, th + 1, cz, [5, 6, 4][v], 1, A[1]);
  disc(b, cx, th + 2, cz, [3, 4, 2][v], 1, A[2]);
  b.decal('py', th + 3, cx - 1, cz, 1, 1, A[1]);
};

const tree_dead: Gen = (b, { variant }) => {
  const G = 0x8a8478, G2 = 0x6a655b;
  switch (variant % 3) {
    case 0:
      b.box(-1, 0, -1, 2, 8, 2, G); b.box(-1, 0, -1, 1, 8, 1, G2);
      b.box(1, 5, 0, 3, 1, 1, G2); b.box(3, 6, 0, 1, 2, 1, G2);
      b.box(-4, 6, 0, 3, 1, 1, G); b.box(-4, 7, 0, 1, 2, 1, G);
      b.box(0, 8, 0, 1, 2, 1, G2);
      break;
    case 1:
      b.box(-1, 0, -1, 2, 5, 2, G); b.box(-2, 5, -1, 2, 3, 2, G2); b.box(0, 5, 0, 3, 1, 1, G); b.box(2, 6, 0, 1, 3, 1, G);
      b.box(-3, 8, -1, 1, 2, 1, G);
      break;
    default:
      b.box(-1, 0, -1, 3, 3, 3, G); b.decal('py', 3, -1, -1, 3, 3, 0xb4aa94);
      b.box(2, 0, 2, 5, 2, 2, G2); b.decal('px', 7, 2, 0, 2, 2, 0xb4aa94);
      break;
  }
};

const cactus: Gen = (b, { variant }) => {
  const C = 0x4aa048, C2 = 0x3a8a3c;
  const saguaro = (x: number, z: number, h: number, arms: boolean) => {
    b.box(x, 0, z, 2, h, 2, C); b.box(x, 0, z, 1, h, 2, C2);
    if (arms) {
      b.box(x - 3, 3, z, 3, 2, 2, C); b.box(x - 3, 5, z, 2, 3, 2, C);
      b.box(x + 2, 4, z, 3, 2, 2, C); b.box(x + 3, 6, z, 2, 2, 2, C);
    }
    b.box(x, h, z, 1, 1, 1, 0xf0a0c0);
  };
  if (variant % 3 === 0) saguaro(-1, -1, 9, true);
  else if (variant % 3 === 1) {
    b.box(-3, 0, -3, 6, 3, 6, C); b.box(-2, 3, -2, 4, 1, 4, C2);
    b.decal('pz', 3, -2, 0, 1, 3, C2); b.decal('pz', 3, 1, 0, 1, 3, C2); b.decal('px', 3, -1, 0, 1, 3, C2);
    b.box(-1, 4, -1, 2, 1, 2, 0xe8608a);
  } else { saguaro(-4, -2, 7, false); saguaro(1, 1, 10, true); }
};

const bush: Gen = (b, { variant }) => {
  const r = mulberry(13 + variant);
  const cols: [number, number, number] = variant % 3 === 2 ? [0x24502a, 0x346a36, 0x4a8a46] : [0x2f6a2c, 0x48923a, 0x66b84a];
  canopy(b, 0, 0, 0, [3, 4, 3, 2], cols, 1, r);
  if (variant % 3 === 1) {
    for (const [x, z] of [[-2, 1], [1, -2], [2, 2], [-1, -1]]) b.decal('py', 3, x, z, 1, 1, 0xf2d0e0);
    b.decal('pz', 4, -3, 2, 1, 1, 0xe8708a);
  }
  if (variant % 3 === 0) { b.decal('pz', 4, -2, 1, 1, 1, 0xd8404a); b.decal('px', 4, 1, 1, 1, 1, 0xd8404a); b.decal('py', 4, 1, 1, 1, 1, 0xd8404a); }
  if (variant % 3 === 2) b.box(3, 0, -3, 2, 2, 2, 0x4a8a46);
};

const reeds: Gen = (b, { variant }) => {
  const r = mulberry(3 + variant);
  const n = 9 + (variant % 3) * 2;
  for (let i = 0; i < n; i++) {
    const x = Math.round((r() - 0.5) * 12), z = Math.round((r() - 0.5) * 12);
    const h = 4 + Math.floor(r() * 5);
    b.box(x, 0, z, 1, h, 1, i % 2 ? 0x8aa84a : 0x6a9040);
    if (variant % 3 !== 1 && i % 2 === 0) b.box(x, h, z, 1, 2, 1, 0x6a4426); // cattail
    else b.box(x, h, z, 1, 1, 1, 0xb0c060);
  }
  if (variant % 3 === 2) { b.box(-2, 0, -2, 4, 1, 4, 0x3f8a3c); b.decal('py', 1, 0, 0, 1, 1, 0xf2d0e0); }
};

const rock: Gen = (b, { variant }) => {
  const G = 0x8a8c92, G2 = 0x72747b, G3 = 0xa6a8ae;
  switch (variant % 4) {
    case 0:
      b.box(-4, 0, -3, 8, 4, 6, G2); b.box(-3, 4, -2, 6, 2, 4, G); b.box(-1, 6, -1, 3, 1, 2, G3); b.box(3, 0, 2, 3, 2, 3, G);
      b.decal('pz', 3, -3, 1, 2, 1, G3);
      break;
    case 1:
      b.box(-5, 0, -2, 4, 3, 4, G); b.box(0, 0, 0, 4, 2, 4, G2); b.box(-1, 0, -5, 3, 3, 3, G3); b.box(-4, 3, -1, 2, 1, 2, G3);
      break;
    case 2:
      b.box(-2, 0, -2, 4, 6, 4, G2); b.box(-1, 6, -1, 3, 3, 3, G); b.box(0, 9, 0, 1, 1, 1, G3); b.box(3, 0, 1, 3, 2, 3, G);
      break;
    default:
      b.box(-6, 0, -3, 12, 1, 6, G2); b.box(-4, 1, -2, 8, 2, 4, G); b.box(-2, 3, -1, 3, 1, 2, G3); b.box(4, 1, -3, 2, 2, 2, G3);
      break;
  }
};

const boulder_snow: Gen = (b, { variant }) => {
  const G = 0x7c7f88, G2 = 0x666a73, S = 0xf2f6fa, S2 = 0xd8e4f0;
  switch (variant % 3) {
    case 0:
      b.box(-4, 0, -3, 8, 4, 6, G2); b.box(-3, 4, -2, 6, 2, 4, G); b.box(-3, 6, -2, 6, 1, 4, S); b.box(-1, 7, -1, 3, 1, 2, S);
      b.decal('py', 4, -4, -3, 3, 2, S2);
      break;
    case 1:
      b.box(-5, 0, -2, 4, 3, 4, G); b.box(-5, 3, -2, 4, 1, 4, S); b.box(0, 0, 0, 4, 2, 4, G2); b.box(0, 2, 0, 4, 1, 4, S2);
      b.box(-1, 0, -5, 3, 3, 3, G); b.box(-1, 3, -5, 3, 1, 3, S);
      break;
    default:
      b.box(-2, 0, -2, 4, 5, 4, G2); b.box(-2, 5, -2, 4, 2, 4, S); b.box(-1, 7, -1, 2, 1, 2, S2); b.box(3, 0, 1, 3, 2, 3, G); b.box(3, 2, 1, 3, 1, 3, S);
      break;
  }
};

// resource_marker: variant = Resource id (0..15). Small props, ~0.3 tile.
const resource_marker: Gen = (b, { variant }) => {
  switch (variant % 16) {
    case 1: { // fish: blue water patch with a jumping fish
      b.decal('py', 0, -4, -4, 8, 8, 0x4a9ad8);
      b.decal('py', 0, -2, -2, 4, 4, 0x6ab8f0);
      b.box(-2, 3, -1, 3, 1, 1, 0xc8d8e8); b.box(1, 4, -1, 1, 1, 1, 0xe8f0f8); b.box(-3, 4, -1, 1, 1, 1, 0xa8bcd0); b.box(-4, 5, -1, 1, 1, 1, 0xa8bcd0);
      b.box(-1, 3, -1, 1, 1, 1, 0x4a6a8a);
      b.box(2, 0, 0, 1, 1, 1, 0xffffff); b.box(-3, 0, 1, 1, 1, 1, 0xffffff);
      break;
    }
    case 2: { // game: a deer
      deer(b, -3, -1);
      break;
    }
    case 3: { // grain sheaves
      for (const [x, z] of [[-4, -2], [-1, 1], [2, -2], [0, -4]]) {
        b.box(x, 0, z, 2, 1, 2, 0xc8a238); b.box(x, 1, z, 2, 3, 2, 0xe6c04a); b.box(x, 2, z, 2, 1, 2, 0x8a6a30); b.box(x, 4, z, 1, 1, 1, 0xf2d870);
      }
      break;
    }
    case 4: { // horses
      horse(b, -4, -1, 0, 0x8a5a30);
      break;
    }
    case 5: { // stone blocks
      b.box(-4, 0, -3, 4, 2, 3, 0x9a9ca3); b.box(0, 0, -2, 4, 3, 4, 0x80828a); b.box(-3, 2, -2, 3, 2, 3, 0xb0b2b8); b.box(-4, 0, 1, 3, 1, 3, 0x72747b);
      break;
    }
    case 6: { // iron: dark ore with rust specks
      b.box(-4, 0, -3, 6, 3, 5, 0x3a3c44); b.box(-2, 3, -2, 4, 2, 3, 0x2c2e36); b.box(2, 0, 1, 3, 2, 3, 0x484a52);
      for (const [x, y, z] of [[-3, 2, 2], [0, 4, 1], [2, 1, 4], [-4, 1, 0]]) b.decal('pz', z + 1, x, y, 1, 1, 0xb4532a);
      b.decal('py', 5, -1, -1, 2, 1, 0xc8643a);
      break;
    }
    case 7: { // copper: teal with orange
      b.box(-4, 0, -3, 6, 3, 5, 0x2f8f8a); b.box(-2, 3, -2, 4, 2, 3, 0x3aa89f); b.box(2, 0, 1, 3, 2, 3, 0x2a7a76);
      for (const [x, y, z] of [[-3, 1, 2], [0, 4, 1], [2, 1, 4]]) b.decal('pz', z + 1, x, y, 2, 1, 0xe0802a);
      b.decal('py', 5, -1, -1, 2, 2, 0xe0802a);
      break;
    }
    case 8: { // gold nuggets
      b.box(-4, 0, -3, 7, 2, 5, 0x5a4a3a);
      for (const [x, y, z, s] of [[-3, 2, -1, 2], [0, 2, 0, 2], [-1, 2, -2, 1], [1, 2, 2, 1], [-2, 4, 0, 1]]) b.box(x, y, z, s, s, s, 0xf0c83a);
      b.decal('py', 2, -4, -3, 1, 1, 0xfff0a0);
      break;
    }
    case 9: { // gems: bright crystals
      b.box(-4, 0, -2, 7, 1, 5, 0x6a6a78);
      b.box(-3, 1, -1, 1, 4, 1, 0xd04aa8); b.box(-2, 1, 1, 1, 3, 1, 0xe070c8);
      b.box(0, 1, -1, 2, 5, 2, 0x4ac8e8); b.box(1, 6, -1, 1, 1, 1, 0xd8f8ff);
      b.box(2, 1, 1, 1, 3, 1, 0x8a5ae0);
      b.box(0, 6, 0, 1, 1, 1, 0xe8fcff);
      break;
    }
    case 10: { // salt pans
      b.box(-5, 0, -4, 10, 1, 8, 0xb8c8d8);
      b.box(-4, 1, -3, 4, 1, 3, 0xffffff); b.box(1, 1, 0, 3, 1, 3, 0xf0f4f8); b.box(-3, 2, -2, 2, 1, 2, 0xffffff);
      b.decal('py', 1, -4, 1, 3, 2, 0xd8e4f0);
      break;
    }
    case 11: { // spices: sacks
      b.box(-4, 0, -2, 3, 3, 3, 0xc8402a); b.box(-4, 3, -2, 3, 1, 3, 0xe08a2a);
      b.box(0, 0, -3, 3, 2, 3, 0xe0b030); b.box(0, 2, -3, 3, 1, 3, 0xd07a22);
      b.box(-1, 0, 1, 3, 2, 3, 0xa8381e); b.box(-1, 2, 1, 3, 1, 3, 0xf0a030);
      break;
    }
    case 12: { // furs on a rack
      b.box(-5, 0, 0, 1, 6, 1, 0x5a3d26); b.box(4, 0, 0, 1, 6, 1, 0x5a3d26); b.box(-5, 5, 0, 10, 1, 1, 0x6b4426);
      b.box(-4, 1, 0, 3, 4, 1, 0x8a5a38); b.box(-1, 2, 0, 2, 3, 1, 0xe8e0d0); b.box(1, 1, 0, 3, 4, 1, 0x5a3e2e);
      b.box(-3, 0, 2, 4, 1, 3, 0x7a5a42);
      break;
    }
    case 13: { // incense burner with smoke
      b.box(-2, 0, -2, 4, 1, 4, 0x8a6a2a); b.box(-3, 1, -3, 6, 2, 6, 0xd9b44a); b.box(-2, 3, -2, 4, 1, 4, 0xb8892a); b.box(-1, 3, -1, 2, 1, 2, 0xf08a28);
      b.box(0, 4, 0, 1, 2, 1, 0xe8e8ee); b.box(1, 6, 0, 1, 2, 1, 0xd0d0d8); b.box(0, 8, 1, 1, 1, 1, 0xc0c0c8);
      break;
    }
    case 14: { // marble blocks
      b.box(-4, 0, -3, 4, 3, 4, 0xf4f0e8); b.box(0, 0, -2, 4, 2, 4, 0xe8e4dc); b.box(-3, 3, -2, 3, 2, 3, 0xfaf8f2);
      b.decal('pz', 1, -4, 1, 2, 1, 0x8a8a96); b.decal('px', 4, -1, 0, 1, 2, 0x9a9aa6); b.decal('py', 5, -3, -2, 2, 1, 0xa0a0ac);
      break;
    }
    case 15: { // wine: amphora and vines
      b.box(-4, 0, -2, 3, 3, 3, 0xb8602e); b.box(-3, 3, -1, 1, 1, 1, 0xb8602e); b.box(-4, 2, -2, 3, 1, 3, 0x8a4220);
      b.box(1, 0, -3, 1, 4, 1, 0x6b4a2a); b.box(3, 0, 1, 1, 4, 1, 0x6b4a2a); b.box(1, 3, -3, 3, 1, 1, 0x3f8a3a);
      b.box(2, 1, -3, 1, 2, 1, 0x8a2a6a); b.box(1, 1, -3, 1, 1, 1, 0x6a2a8a);
      b.box(1, 3, 0, 1, 1, 4, 0x3f8a3a); b.box(1, 2, 1, 1, 1, 1, 0x6a2a8a);
      break;
    }
    default: { // generic cache
      b.box(-3, 0, -3, 6, 2, 6, 0x9a7a4a); b.box(-2, 2, -2, 4, 1, 4, 0xb8924a);
    }
  }
};

export const FLORA_GENS: Partial<Record<ModelKind, Gen>> = {
  tree_oak, tree_pine, tree_palm, tree_jungle, tree_savanna, tree_dead, cactus, bush, reeds, rock, boulder_snow, resource_marker,
};
void _bear;

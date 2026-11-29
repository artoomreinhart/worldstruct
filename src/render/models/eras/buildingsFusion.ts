// Tech age 4, Fusion (near future): round pearl-white eco-architecture wrapped in gardens, aqua glass,
// hydroponic domes and the mint glow of fusion reactors. Almost nothing is square.
// Ownership shows on rim rings, canopies, petal tips and light fins.
import type { VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { disc, dome, person } from '../shapes';
import { cow, horse, sheep } from '../animals';
import {
  CROPS, FLEECE, GOLD, SKIN, TRUNK, WATER, crystal, hoop, onFace, paint, profile, ring, tree, waterPatch,
  type EraSet,
} from './buildingsKit';

const PEARL = 0xf4f4e8, PEARL2 = 0xd4e0d2, SHADE = 0x9ab4ac, DECK = 0x52707a, LEAF = 0x44b44c, LEAF2 = 0x2c8c46;
const BLOOM = 0xf49ac4, AQUA = 0x3cc4c4, AQUA2 = 0x268c9c, PANE = 0xa4ece0, GLOW = 0x7cffe4, CORE = 0xeafff8;
const MOSSY = 0x74c460, AMBER = 0xffd468;

const meadow = (b: VoxelBuilder, col = 0x6cbc54): void => paint(b, -8, -8, 16, 16, col);
const plaza = (b: VoxelBuilder): void => { paint(b, -8, -8, 16, 16, PEARL2); paint(b, -6, -1, 12, 2, GLOW, 0.04); paint(b, -1, -6, 2, 5, GLOW, 0.04); };

function bush(b: VoxelBuilder, x: number, z: number, y = 0, col = LEAF): void {
  b.box(x, y, z, 2, 2, 2, col);
}

/** One curved storey: a pearl floor plate with a recessed aqua window band. Returns top y. */
function storey(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, h = 3, glass = AQUA, plate = PEARL): number {
  disc(b, cx, y, cz, r, 1, plate);
  disc(b, cx, y + 1, cz, Math.max(1, r - 1), h - 1, glass);
  return y + h;
}

/** Roof garden: lawn disc with a green rim and a couple of shrubs. Returns top y. */
function garden(b: VoxelBuilder, cx: number, y: number, cz: number, r: number): number {
  disc(b, cx, y, cz, r, 1, PEARL);
  disc(b, cx, y + 1, cz, r - 1, 1, LEAF);
  if (r >= 4) bush(b, cx + r - 3, cz, y + 2, LEAF2);
  return y + 1;
}

/** Glowing orb centred on (cx, cz), bottom at y. */
function orb(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, col = GLOW, core = CORE): number {
  if (r <= 1) { b.box(cx - 1, y, cz - 1, 2, 2, 2, col); return y + 2; }
  const radii = r === 2 ? [1, 2, 2, 1] : r === 3 ? [2, 3, 3, 3, 2] : [2, 3, 4, 4, 4, 3, 2];
  return profile(b, cx, y, cz, radii, 1, (i) => (i === Math.floor(radii.length / 2) ? core : col));
}

/** Dome of glass whose banded layers show the planting rows inside. */
function bioDome(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, crop: number): number {
  disc(b, cx, y, cz, r, 1, PEARL);
  let yy = y + 1;
  for (let k = 0; k < r; k++) {
    const rad = Math.max(1, Math.round(Math.sqrt(r * r - k * k)));
    disc(b, cx, yy, cz, rad, 1, k % 2 ? crop : PANE);
    yy++;
  }
  b.box(cx - 1, yy, cz - 1, 2, 1, 2, PEARL);
  onFace(b, { x: cx - 1, z: cz - r, w: 2, d: 2 * r }, 'pz', 0, y, 2, 2, DECK, 0, 1);
  return yy + 1;
}

const house: Gen = (b, { level, variant }) => {
  const v = variant % 2;
  if (level === 0) {
    meadow(b);
    if (v === 0) {
      disc(b, -1, 0, -1, 6, 1, PEARL2);
      disc(b, -1, 1, -1, 5, 3, PEARL);
      disc(b, -1, 2, -1, 5, 1, AQUA);
      disc(b, -1, 4, -1, 5, 1, 0xffffff, 0.9);
      const t = dome(b, -1, 5, -1, 4, PEARL);
      b.box(-2, t, -2, 2, 1, 2, GLOW);
      b.box(-2, 1, 4, 2, 2, 1, GLOW);
      bush(b, 4, 4); bush(b, 6, 1, 0, BLOOM); bush(b, -8, 4, 0, LEAF2);
    } else {
      const pod = (cx: number, cz: number, r: number): void => {
        disc(b, cx, 0, cz, r, 3, PEARL);
        disc(b, cx, 1, cz, r, 1, AQUA);
        disc(b, cx, 3, cz, r, 1, 0xffffff, 0.9);
        const t = dome(b, cx, 4, cz, r - 1, MOSSY);
        b.box(cx - 1, t, cz - 1, 2, 1, 2, PEARL);
        b.box(cx - 1, 0, cz + r - 1, 2, 2, 1, GLOW);
      };
      pod(-3, -3, 4); pod(4, 3, 3);
      b.box(-1, 1, -1, 4, 2, 2, PANE);
      tree(b, -7, 4); bush(b, 5, -6, 0, BLOOM);
    }
    return;
  }
  if (level === 1) {
    meadow(b);
    if (v === 0) {
      // garden saucer on a stem
      disc(b, 0, 0, 0, 3, 1, PEARL2);
      disc(b, 0, 1, 0, 2, 5, PEARL);
      b.box(-1, 1, 2, 2, 3, 1, GLOW);
      disc(b, 0, 6, 0, 5, 1, SHADE);
      disc(b, 0, 7, 0, 7, 1, 0xffffff, 0.9);
      disc(b, 0, 8, 0, 6, 3, AQUA);
      const y = garden(b, 0, 11, 0, 7);
      const t = dome(b, 0, y, 0, 3, PEARL);
      b.box(-1, t, -1, 2, 2, 2, GLOW);
      bush(b, -7, 5); bush(b, 5, 5, 0, BLOOM); tree(b, 4, -8);
    } else {
      let y = storey(b, -1, 0, -1, 7, 4, AQUA2);
      y = garden(b, -1, y, -1, 7);
      y = storey(b, -2, y, -2, 5, 4, AQUA);
      disc(b, -2, y, -2, 5, 1, LEAF);
      y++;
      y = storey(b, -3, y, -3, 3, 3, PANE);
      disc(b, -3, y, -3, 4, 1, 0xffffff, 0.9);
      b.box(-4, y + 1, -4, 2, 1, 2, GLOW);
      b.box(-2, 1, 6, 2, 2, 1, GLOW);
    }
    return;
  }
  plaza(b);
  if (level === 2) {
    if (v === 0) {
      let y = 0;
      [6, 5, 5, 6, 5, 4].forEach((r, i) => {
        y = storey(b, 0, y, 0, r, 3, i % 2 ? AQUA : AQUA2);
        if (i === 0 || i === 3) disc(b, 0, y - 2, 0, r + 1, 1, LEAF);
      });
      y = garden(b, 0, y, 0, 5);
      disc(b, 0, y, 0, 2, 2, 0xffffff, 0.9);
      orb(b, 0, y + 2, 0, 1);
      b.box(-1, 0, 6, 2, 2, 1, GLOW);
      bush(b, 6, -7, 0, BLOOM);
    } else {
      const stalk = (cx: number, cz: number, h: number, r: number, saucers: number): void => {
        disc(b, cx, 0, cz, 2, h, PEARL);
        for (let i = 0; i < saucers; i++) {
          const y = h - 4 - i * 6;
          disc(b, cx, y, cz, r, 1, i === 0 ? 0xffffff : PEARL, i === 0 ? 0.9 : 0);
          disc(b, cx, y + 1, cz, r - 1, 2, AQUA);
          if (i === 0) garden(b, cx, y + 3, cz, r);
          else disc(b, cx, y + 3, cz, r, 1, MOSSY);
        }
        dome(b, cx, h, cz, 2, PEARL);
        b.box(cx - 1, h + 2, cz - 1, 2, 2, 2, GLOW);
      };
      stalk(-3, -3, 22, 5, 3);
      stalk(4, 3, 13, 4, 2);
      b.box(-2, 9, -1, 5, 1, 2, PANE);
      bush(b, -7, 5, 0, LEAF2);
    }
    return;
  }
  if (v === 0) {
    // waisted eco-tower
    let y = 0;
    [7, 6, 5, 4, 4, 4, 5, 6, 5, 4].forEach((r, i) => {
      y = storey(b, 0, y, 0, r, 3, i % 2 ? AQUA : AQUA2);
      if (i === 1 || i === 6) disc(b, 0, y - 2, 0, r + 1, 1, i === 1 ? LEAF : MOSSY);
    });
    y = garden(b, 0, y, 0, 4);
    disc(b, 0, y, 0, 2, 2, PEARL);
    b.box(0, y + 2, 0, 1, 2, 1, GLOW);
    disc(b, 0, y + 3, 0, 3, 1, 0xffffff, 1);
    b.box(-1, 6, 5, 1, 12, 1, 0xffffff, 1);
    b.box(5, 6, -1, 1, 12, 1, 0xffffff, 1);
    bush(b, -8, 6, 0, BLOOM);
  } else {
    // helix tower: garden floors winding round a glowing core
    disc(b, 0, 0, 0, 7, 2, PEARL2);
    disc(b, 0, 2, 0, 2, 29, PEARL);
    const turn: [number, number][] = [[2, 0], [1, 2], [-1, 2], [-2, 0], [-1, -2], [1, -2]];
    for (let i = 0; i < 7; i++) {
      const [ox, oz] = turn[i % 6];
      const r = i < 5 ? 5 : 4;
      const y = 2 + i * 4;
      disc(b, ox, y, oz, r, 1, i % 3 === 2 ? 0xffffff : PEARL, i % 3 === 2 ? 0.9 : 0);
      disc(b, ox, y + 1, oz, r - 1, 2, i % 2 ? AQUA : AQUA2);
      if (i % 2 === 0) b.box(ox + (ox >= 0 ? 1 : -3), y + 3, oz + (oz >= 0 ? 1 : -3), 2, 1, 2, LEAF);
    }
    disc(b, 0, 30, 0, 4, 1, 0xffffff, 1);
    orb(b, 0, 31, 0, 2);
  }
};

const farm: Gen = (b, { level, variant }) => {
  const crop = [0xd8c048, 0x4cb43c, 0xc45c9c][variant % 3];
  const [c1, c2] = CROPS[variant % 3];
  meadow(b, 0x8a9c74);
  bioDome(b, -3, 0, -3, 5, crop);
  // open aeroponic troughs
  for (let i = 0; i < 3; i++) { b.box(-8, 0, 3 + i * 2, level >= 2 ? 8 : 10, 1, 1, i % 2 ? c2 : c1); paint(b, -8, 2.25 + i * 2, level >= 2 ? 8 : 10, 0.5, GLOW, 0.05); }
  if (level >= 1) bioDome(b, 4, 0, 4, 3, crop);
  if (level >= 2) {
    // grow tower
    // only one crop variant raises the tall tower, so farmland stays low
    const n = level >= 3 && variant % 3 === 0 ? 5 : 3;
    if (level >= 3 && variant % 3 !== 0) orb(b, 5, n * 3 + 4, -4, 1);
    disc(b, 5, 0, -4, 1, n * 3 + 1, PEARL);
    for (let i = 0; i < n; i++) { disc(b, 5, 1 + i * 3, -4, 3, 1, PEARL2); disc(b, 5, 2 + i * 3, -4, 2, 1, i % 2 ? crop : LEAF); }
    disc(b, 5, 1 + n * 3, -4, 3, 1, 0xffffff, 0.85);
    b.box(4, 2 + n * 3, -5, 2, 1, 2, GLOW);
  } else { b.box(5, 0, -5, 2, 3, 2, PEARL); b.box(5, 3, -5, 2, 1, 2, GLOW); }
};

const pasture: Gen = (b, { level, variant }) => {
  meadow(b, 0x68c050);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x = Math.round(Math.cos(a) * 7.4 - 0.5), z = Math.round(Math.sin(a) * 7.4 - 0.5);
    b.box(x, 0, z, 1, 2, 1, PEARL); b.box(x, 2, z, 1, 1, 1, GLOW);
  }
  const v = variant % 3;
  const spots: [number, number][] = [[-5, -2], [0, 1], [-3, 4]];
  if (level >= 1) spots.push([1, -6]);
  spots.forEach(([x, z], i) => {
    if (v === 0) sheep(b, x, z, 0, i === 1 ? 0xf4d8e8 : FLEECE[i % 3]);
    else if (v === 1) cow(b, x - 1, z, 0, i % 2 ? 0x6b4a2e : 0xeee6d6, 0x8a6a4a);
    else horse(b, x, z, 0, i % 2 ? 0xd8d4c8 : 0x9a6a42);
  });
  disc(b, -3, 0, -4, 3, 2, PEARL);
  disc(b, -3, 2, -4, 3, 1, 0xffffff, 0.85);
  dome(b, -3, 3, -4, 2, PEARL2);
  onFace(b, { x: -4, z: -7, w: 2, d: 6 }, 'pz', 0, 0, 2, 2, DECK, 0, 1);
  if (level >= 2) { paint(b, 2, 2, 4, 3, WATER, 0.06); tree(b, 4, -4); }
  if (level >= 3) { b.box(-7, 0, 2, 1, 8, 1, PEARL); orb(b, -6, 8, 2, 1); }
};

const lumber_camp: Gen = (b, { level }) => {
  meadow(b, 0x7ca464);
  // arbor columns: fast-grown trees in ringed growth chambers
  const chamber = (cx: number, cz: number, h: number): void => {
    disc(b, cx, 0, cz, 3, 2, PEARL);
    disc(b, cx, 1, cz, 3, 1, GLOW);
    b.box(cx - 1, 2, cz - 1, 2, h - 3, 2, TRUNK);
    disc(b, cx, h - 2, cz, 2, 2, LEAF);
    disc(b, cx, h, cz, 1, 1, MOSSY);
    ring(b, cx, h + 2, cz, 3, 1, PEARL);
    b.box(cx - 3, 2, cz - 1, 1, h, 1, PEARL2);
  };
  chamber(-4, -4, 7 + level);
  chamber(4, -4, 6);
  if (level >= 2) chamber(-4, 4, 6);
  // curved timber printer
  b.box(0, 0, 2, 1, 5, 1, PEARL); b.box(7, 0, 2, 1, 5, 1, PEARL); b.box(1, 5, 2, 6, 1, 1, PEARL);
  b.box(3, 4, 2, 2, 1, 1, GLOW);
  for (let i = 0; i < 2 + Math.min(2, level); i++) b.box(1, i, 4 + (i % 2), 6, 1, 2, i % 2 ? 0xd8ae72 : 0xc49458);
  if (level >= 1 && level < 2) bush(b, -6, 4, 0, LEAF2);
  if (level >= 3) orb(b, 4, 13, -4, 2);
};

const mine: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x7c7064);
  ring(b, 0, 0, 0, 7, 3, PEARL2, 0, 2);
  ring(b, 0, 3, 0, 7, 1, 0xffffff, 0.85);
  disc(b, 0, 0, 0, 4, 1, 0x3c342c);
  disc(b, 0, 1, 0, 2, 1, GLOW);
  // three curved arms holding the plasma drill
  const h = 10 + level * 2;
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1]]) {
    for (let i = 0; i < 4; i++) {
      const o = 5 - i;
      b.box(dx * o - (dx > 0 ? 1 : 0), 3 + Math.round((i * (h - 3)) / 4), dz * o - (dz > 0 ? 1 : 0), 1, Math.ceil((h - 3) / 4) + 1, 1, PEARL);
    }
  }
  disc(b, 0, h, 0, 3, 2, PEARL);
  disc(b, 0, h + 2, 0, 2, 1, 0xffffff, 1);
  b.box(-1, 4, -1, 2, h - 4, 2, CORE);
  disc(b, 0, 3, 0, 2, 1, AQUA);
  // levitating ore
  b.box(4, 6, 3, 2, 2, 2, 0xd89a3a); b.box(-6, 8, 3, 2, 1, 2, 0xd89a3a);
  disc(b, 5, 0, 5, 2, 3, PEARL); b.box(4, 3, 4, 2, 1, 2, 0xd89a3a);
  if (level >= 1) b.box(2, h - 2, 4, 1, 1, 1, 0xd89a3a);
  if (level >= 2) orb(b, 0, h + 3, 0, 2);
  if (level >= 3) { ring(b, 0, h - 3, 0, 5, 1, GLOW); }
};

function hoverBoat(b: VoxelBuilder, x: number, z: number): void {
  b.box(x, 1, z + 1, 4, 1, 8, GLOW);
  b.box(x, 2, z + 1, 4, 2, 8, PEARL);
  b.box(x + 1, 2, z, 2, 2, 1, PEARL); b.box(x + 1, 2, z + 9, 2, 1, 1, PEARL);
  b.box(x + 1, 4, z + 3, 2, 2, 3, AQUA);
  b.box(x, 4, z + 1, 4, 1, 2, 0xffffff, 1);
}

const dock: Gen = (b, { level }) => {
  waterPatch(b, 0, -8, 8, 16);
  // swept quay with a lit lip
  const lip: [number, number][] = [[-8, 6], [-4, 8], [0, 8], [4, 7]];
  for (const [z, w] of lip) { b.box(-8, 0, z, w, 2, 4, PEARL2); b.box(-8 + w, 1, z, 1, 1, 4, GLOW); }
  b.oy = 2;
  disc(b, -4, 0, -4, 4, 3, PEARL);
  disc(b, -4, 1, -4, 4, 1, AQUA);
  disc(b, -4, 3, -4, 4, 1, 0xffffff, 0.85);
  dome(b, -4, 4, -4, 3, PANE);
  if (level >= 1) { disc(b, -5, 0, 4, 3, 1, DECK); ring(b, -5, 1, 4, 3, 1, 0xffffff, 1); }
  if (level >= 2) { disc(b, -2, 0, 2, 1, 10, PEARL); orb(b, -2, 10, 2, 2); }
  if (level >= 3) { storey(b, -4, 7, -4, 3, 3, AQUA2); disc(b, -4, 10, -4, 4, 1, PEARL); b.box(-5, 11, -5, 2, 4, 2, GLOW); }
  b.oy = 0;
  hoverBoat(b, 3, -5 + (level % 2));
};

const market: Gen = (b, { level }) => {
  plaza(b);
  const canopy = (cx: number, cz: number, r: number, h: number, tinted: boolean): void => {
    b.box(cx - 1, 0, cz - 1, 2, h, 2, PEARL);
    disc(b, cx, h, cz, r, 1, tinted ? 0xffffff : PEARL, tinted ? 1 : 0);
    disc(b, cx, h + 1, cz, Math.max(1, r - 2), 1, tinted ? PEARL : 0xffffff, tinted ? 0 : 0.85);
    ring(b, cx, 0, cz, Math.max(2, r - 1), 2, PEARL2);
    b.box(cx + r - 3, 2, cz, 1, 1, 1, AMBER); b.box(cx - r + 2, 2, cz - 1, 1, 1, 1, BLOOM);
  };
  canopy(-4, -4, 4, 6, true);
  if (level >= 1) canopy(4, -4, 4, 8, false);
  if (level >= 2) canopy(-4, 4, 4, 5, false);
  if (level >= 3) { canopy(4, 4, 4, 6, true); canopy(0, -1, 5, 13, true); }
  disc(b, 2, 0, 2, 2, 1, AQUA);
  orb(b, 2, 2 + (level >= 3 ? 0 : 1), 2, 1);
  if (level < 2) { bush(b, -6, 3); bush(b, -3, 5, 0, BLOOM); }
  for (let i = 0; i < 2 + Math.min(1, level); i++) person(b, -1 + i * 3, 5 - i * 4, { body: [PEARL, AQUA, BLOOM][i], head: SKIN, legs: 1 });
};

/** Tokamak: a banded torus with plasma glowing inside it. */
function torus(b: VoxelBuilder, cx: number, y: number, cz: number, r: number): void {
  ring(b, cx, y, cz, r, 1, DECK, 0, 2);
  ring(b, cx, y + 1, cz, r, 1, GLOW, 0, 2);
  ring(b, cx, y + 2, cz, r, 1, PEARL, 0, 2);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    b.box(cx + dx * (r - 1) - (dx > 0 ? 1 : dx < 0 ? 0 : 1), y - 1, cz + dz * (r - 1) - (dz > 0 ? 1 : dz < 0 ? 0 : 1), dx ? 1 : 2, 5, dz ? 1 : 2, 0xffffff, 0.9);
  }
}

const workshop: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, SHADE);
  disc(b, 0, 0, 0, 7, 1, PEARL2);
  torus(b, 0, 2, 0, 7);
  disc(b, 0, 1, 0, 3, 4, PEARL);
  disc(b, 0, 5, 0, 3, 1, 0xffffff, 0.9);
  const y = orb(b, 0, 6, 0, level >= 1 ? 3 : 2);
  if (level >= 2) { torus(b, 0, y + 1, 0, 4); disc(b, 0, y, 0, 1, 5, CORE); }
  if (level >= 3) { for (const [x, z] of [[-7, -7], [5, -7]]) { b.box(x, 0, z, 2, 18, 2, PEARL); b.box(x, 18, z, 2, 2, 2, GLOW); } b.box(-1, y + 6, -1, 2, 6, 2, PEARL); b.box(-1, y + 12, -1, 2, 1, 2, GLOW); }
  else { b.box(-7, 0, -7, 2, 8 + level * 2, 2, PEARL); b.box(-7, 8 + level * 2, -7, 2, 1, 2, GLOW); }
};

const granary: Gen = (b, { level }) => {
  meadow(b, 0x8cac80);
  const sphere = (cx: number, cz: number, r: number, lift: number): void => {
    disc(b, cx, 0, cz, Math.max(1, r - 2), 1, DECK);
    b.box(cx - 1, 0, cz - 1, 2, lift, 2, PEARL2);
    const radii = r >= 4 ? [2, 3, 4, 4, 4, 4, 3, 2] : [2, 3, 3, 3, 2];
    profile(b, cx, lift, cz, radii, 1, (i) => (i === Math.floor(radii.length / 2) - 1 ? 0xffffff : i === 1 ? GLOW : PEARL), (i) => (i === Math.floor(radii.length / 2) - 1 ? 0.9 : 0));
    b.box(cx - 1, lift + radii.length, cz - 1, 2, 1, 2, MOSSY);
  };
  sphere(level >= 1 ? -3 : 0, level >= 1 ? -3 : -1, 4, 3 + (level >= 3 ? 5 : 0));
  if (level >= 1) sphere(4, 2, 3, 4);
  if (level >= 2) sphere(-4, 4, 3, 2);
  if (level >= 3) { sphere(4, -4, 3, 8); b.box(-2, 9, -4, 5, 1, 1, PANE); }
  bush(b, 6, 6); if (level === 0) { bush(b, -6, 4, 0, LEAF2); bush(b, 3, -6, 0, BLOOM); }
};

/** One lotus petal facing a cardinal direction: a leaf that rises and curls outward. */
function petal(
  b: VoxelBuilder, dx: number, dz: number, r0: number, flare: number, y0: number, h: number, w: number, col = PEARL,
): void {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const out = Math.round(r0 + flare * t * t);
    const ww = Math.max(2, Math.round(w * (i < 3 ? 1 : i === 3 ? 0.65 : 0.3) / 2) * 2);
    const ya = y0 + Math.round((i * h) / n), yb = y0 + Math.round(((i + 1) * h) / n);
    const tint = i >= n - 2 ? 1 : 0;
    const c = tint ? 0xffffff : i === 0 ? PEARL2 : col;
    if (dx) b.box(dx > 0 ? out - 1 : -out - 1, ya, -ww / 2, 2, yb - ya + 1, ww, c, tint);
    else b.box(-ww / 2, ya, dz > 0 ? out - 1 : -out - 1, ww, yb - ya + 1, 2, c, tint);
  }
}

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function lotusShrine(b: VoxelBuilder, level: number): void {
  disc(b, 0, 0, 0, 7, 1, PEARL2);
  ring(b, 0, 1, 0, 7, 1, AQUA);
  for (const [dx, dz] of DIRS) petal(b, dx, dz, 4, 2, 1, 6 + level, 6);
  disc(b, 0, 1, 0, 2, 3, PEARL);
  orb(b, 0, 6 + level, 0, level >= 2 ? 3 : 2);
  if (level >= 3) ring(b, 0, 16, 0, 4, 1, GOLD);
  if (level >= 1) { bush(b, -7, -7, 0, BLOOM); bush(b, 5, 5, 0, BLOOM); }
  if (level >= 2) { bush(b, 5, -7); bush(b, -7, 5); }
}

const shrine: Gen = (b, { level }) => {
  meadow(b);
  lotusShrine(b, level);
};

/** Tiered lotus cathedral with a needle spire and a floating crown of light. */
function cathedral(b: VoxelBuilder, level: number): void {
  disc(b, 0, 0, 0, 7, 2, PEARL2);
  disc(b, 0, 2, 0, 5, 3, AQUA2);
  for (const [dx, dz] of DIRS) petal(b, dx, dz, 5, 2, 1, 8 + level, 8);
  disc(b, 0, 5, 0, 5, 1, PEARL);
  disc(b, 0, 6, 0, 4, 4 + level, AQUA);
  for (const [dx, dz] of DIRS) petal(b, dx, dz, 3, 1, 6, 10 + level * 3, 4);
  let y = 10 + level;
  disc(b, 0, y, 0, 3, 1, PEARL); y++;
  disc(b, 0, y, 0, 2, 5 + level * 2, PEARL); y += 5 + level * 2;
  disc(b, 0, y, 0, 3, 1, 0xffffff, 1); y++;
  b.box(-1, y, -1, 2, 3 + level, 2, PEARL); y += 3 + level;
  orb(b, 0, y, 0, level >= 2 ? 2 : 1);
  if (level >= 2) ring(b, 0, y - 4, 0, 5, 1, GLOW);
  onFace(b, { x: -1, z: -5, w: 2, d: 10 }, 'pz', 0, 2, 2, 3, CORE, 0, 1);
}

const temple: Gen = (b, { level }) => {
  meadow(b);
  cathedral(b, level);
};

const palace: Gen = (b, { level }) => {
  meadow(b);
  paint(b, -2, 2, 4, 6, PEARL2, 0.05);
  if (level === 0) {
    disc(b, 0, 0, -1, 7, 2, PEARL2);
    disc(b, 0, 2, -1, 6, 3, PEARL);
    disc(b, 0, 3, -1, 6, 1, AQUA);
    disc(b, 0, 5, -1, 6, 1, 0xffffff, 0.95);
    const t = dome(b, 0, 6, -1, 5, PEARL);
    b.box(-1, t, -2, 2, 3, 2, PEARL); orb(b, 0, t + 3, -1, 1);
    b.box(-2, 0, 5, 4, 3, 1, GLOW);
    return;
  }
  const core = level >= 3 ? -1 : -2;
  disc(b, 0, 0, core, 6, 2, PEARL2);
  let y = storey(b, 0, 2, core, 6, 4, AQUA2);
  y = garden(b, 0, y, core, 6);
  const floors = level === 1 ? [4, 3, 3] : level === 2 ? [4, 4, 3, 3] : [4, 4, 3, 3, 4, 3];
  floors.forEach((r, i) => { y = storey(b, 0, y, core, r, 3, i % 2 ? AQUA : AQUA2); });
  disc(b, 0, y, core, 4, 1, 0xffffff, 1); y++;
  const t = dome(b, 0, y, core, 3, PEARL);
  b.box(-1, t, core - 1, 2, 2, 2, GOLD);
  orb(b, 0, t + 2, core, level >= 3 ? 2 : 1);
  b.box(-1, 2, core + 6, 2, 3, 1, GLOW);
  if (level >= 2) {
    for (const [cx, cz] of [[-5, 4], [5, -4]]) {
      disc(b, cx, 0, cz, 2, 9, PEARL);
      disc(b, cx, 6, cz, 3, 1, 0xffffff, 0.9);
      disc(b, cx, 7, cz, 2, 2, AQUA);
      dome(b, cx, 9, cz, 2, PEARL2);
      b.box(cx - 1, 11, cz - 1, 2, 2, 2, GLOW);
    }
  }
  if (level >= 3) ring(b, 0, 19, core, 7, 1, 0xffffff, 0.95);
};

const fort: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x788c7c);
  const h = 2 + Math.min(level, 2);
  ring(b, 0, 0, 0, 8, h, PEARL2, 0, 2);
  ring(b, 0, h, 0, 8, 1, 0xffffff, 1);
  // shield emitters
  const posts: [number, number][] = [[-5, -5], [5, -5], [-5, 5], [5, 5]];
  for (let i = 0; i < (level >= 1 ? 4 : 2); i++) {
    const [x, z] = posts[i];
    disc(b, x, 0, z, 2, h + 4, PEARL);
    disc(b, x, h + 4, z, 2, 1, DECK);
    orb(b, x, h + 5, z, 1);
  }
  disc(b, 0, 0, -1, 4, 3 + level, PEARL);
  disc(b, 0, 1 + level, -1, 4, 1, GLOW);
  const t = dome(b, 0, 3 + level, -1, 3, DECK);
  b.box(1, t - 2, -2, 6, 1, 2, PEARL);
  b.box(7, t - 2, -2, 1, 1, 2, GLOW);
  disc(b, 0, t, -1, 1, 2, PEARL);
  if (level >= 2) { b.box(-1, t + 2, -2, 2, 5, 2, PEARL2); orb(b, 0, t + 7, -1, 2); }
  if (level >= 3) { ring(b, 0, t + 8, -1, 6, 1, GLOW); b.box(0, 0, 6, 1, 1, 1, GLOW); }
};

/** Hover tank facing +x. */
function hoverTank(b: VoxelBuilder, x: number, z: number): void {
  b.box(x + 1, 0, z + 1, 4, 1, 2, GLOW);
  b.box(x, 1, z, 6, 2, 4, PEARL2);
  b.box(x + 1, 3, z + 1, 3, 1, 2, 0xffffff, 1);
  b.box(x + 4, 3, z + 1, 4, 1, 1, DECK);
}

const barracks: Gen = (b, { level }) => {
  paint(b, -8, -8, 16, 16, 0x8ca08c);
  const arch = (x: number, w: number, d: number, tall: number): void => {
    b.box(x, 0, -8, w, tall, d, PEARL);
    b.box(x + 1, tall, -8, w - 2, 1, d, PEARL);
    b.box(x + 2, tall + 1, -8, Math.max(1, w - 4), 1, d, 0xffffff, 0.95);
    b.decal('pz', -8 + d, x + 1, 0, w - 2, tall - 0.5, DECK);
    b.decal('px', x + w, -8, tall - 1, d, 0.8, GLOW);
    b.decal('nx', x, -8, tall - 1, d, 0.8, GLOW);
  };
  arch(-8, 7, 9, 3);
  arch(0, 7, level >= 1 ? 10 : 7, 3 + (level >= 2 ? 1 : 0));
  hoverTank(b, -7, 3);
  for (let i = 0; i < 2; i++) person(b, 1 + i * 3, 5, { body: PEARL2, hat: 0xffffff, hatTint: 1, head: SKIN, legs: 1 });
  if (level >= 2) { disc(b, 5, 0, 5, 2, 1, DECK); disc(b, 5, 1, 5, 1, 11, PEARL); disc(b, 5, 10, 5, 3, 2, AQUA); disc(b, 5, 12, 5, 3, 1, 0xffffff, 1); }
  else { b.box(7, 0, 4, 1, 9, 1, PEARL); b.box(5, 5, 4, 2, 4, 1, 0xffffff, 1); }
  if (level >= 3) { hoverTank(b, -4, -1); orb(b, 5, 14, 5, 1); }
};

const library: Gen = (b, { level }) => {
  meadow(b);
  const r = level >= 2 ? 7 : level === 1 ? 6 : 5;
  disc(b, 0, 0, 0, Math.min(8, r + 1), 1, PEARL2);
  disc(b, 0, 1, 0, r, 3, PEARL);
  disc(b, 0, 2, 0, r, 1, AMBER);
  disc(b, 0, 4, 0, r, 1, 0xffffff, 0.9);
  let y = 5;
  for (let k = 0; k < r; k++) {
    const rad = Math.max(1, Math.round(Math.sqrt(r * r - k * k)));
    disc(b, 0, y, 0, rad, 1, k % 3 === 1 ? AQUA : PEARL);
    y++;
  }
  b.box(-1, y, -1, 2, 2, 2, PANE);
  b.box(-1, 1, r, 2, 3, 1, GLOW);
  if (level >= 2) ring(b, 0, 9, 0, 8, 1, GLOW);
  if (level >= 3) { b.box(0, y + 2, 0, 1, 4, 1, PEARL); orb(b, 0, y + 6, 0, 2); ring(b, 0, y + 4, 0, 4, 1, 0xffffff, 1); }
  if (level < 2) { bush(b, -8, 6); bush(b, 6, -8); }
};

const monument: Gen = (b, { variant }) => {
  switch (variant % 6) {
    case 0: { // world tree
      meadow(b);
      disc(b, 0, 0, 0, 6, 1, PEARL2);
      disc(b, 0, 1, 0, 3, 3, TRUNK);
      disc(b, 0, 4, 0, 2, 11, TRUNK);
      for (const [dx, dz] of DIRS) { b.box(dx > 0 ? 2 : dx < 0 ? -5 : -1, 10 + (dx ? 0 : 2), dz > 0 ? 2 : dz < 0 ? -5 : -1, dx ? 3 : 2, 2, dz ? 3 : 2, TRUNK); }
      profile(b, 0, 15, 0, [5, 7, 8, 8, 7, 5, 3], 2, (i) => (i % 2 ? LEAF : LEAF2));
      for (const [x, y, z] of [[7, 18, 2], [-3, 21, 7], [6, 23, -1], [1, 17, 7], [-8, 20, -2], [3, 27, 3]]) b.box(x, y, z, 1, 2, 1, GLOW);
      ring(b, 0, 7, 0, 5, 1, 0xffffff, 1);
      break;
    }
    case 1: { // standing ring of light
      plaza(b);
      b.box(-5, 0, -4, 10, 2, 8, PEARL2);
      b.box(-3, 2, -2, 6, 3, 4, PEARL);
      hoop(b, 0, 16, -1, 8, 2, PEARL);
      hoop(b, 0, 16, -1, 7, 1, GLOW);
      hoop(b, 0, 16, 0, 7, 1, 0xffffff, 1);
      orb(b, 0, 12, 0, 4);
      b.box(-1, 5, -1, 2, 5, 2, PANE);
      break;
    }
    case 2: { // fusion torch
      meadow(b);
      disc(b, 0, 0, 0, 7, 2, PEARL2);
      for (const [dx, dz] of DIRS) petal(b, dx, dz, 4, 0, 2, 7, 4);
      disc(b, 0, 2, 0, 3, 6, PEARL);
      disc(b, 0, 8, 0, 2, 10, PEARL);
      disc(b, 0, 18, 0, 3, 1, 0xffffff, 1);
      disc(b, 0, 19, 0, 4, 2, PEARL);
      orb(b, 0, 21, 0, 4);
      ring(b, 0, 24, 0, 7, 1, GOLD);
      b.box(-1, 28, -1, 2, 4, 2, GLOW);
      break;
    }
    case 3: { // double helix
      plaza(b);
      disc(b, 0, 0, 0, 7, 2, PEARL2);
      disc(b, 0, 2, 0, 2, 30, AQUA2);
      const path: [number, number][] = [[4, 0], [3, 3], [0, 4], [-3, 3], [-4, 0], [-3, -3], [0, -4], [3, -3]];
      for (let i = 0; i < 15; i++) {
        const [x, z] = path[i % 8];
        const y = 2 + i * 2;
        b.box(x - 1, y, z - 1, 2, 3, 2, PEARL);
        b.box(-x - 1, y, -z - 1, 2, 3, 2, 0xffffff, 0.95);
        if (i % 2 === 0) { b.box(Math.min(x, -x), y + 1, Math.min(z, -z), Math.max(1, Math.abs(2 * x)), 1, 1, GLOW); }
      }
      orb(b, 0, 32, 0, 1);
      break;
    }
    case 4: { // great lotus
      meadow(b);
      paint(b, -7, -7, 14, 14, WATER, 0.05);
      disc(b, 0, 0, 0, 4, 3, PEARL2);
      for (const [dx, dz] of DIRS) petal(b, dx, dz, 4, 3, 2, 10, 8);
      for (const [dx, dz] of DIRS) petal(b, dx, dz, 3, 1, 3, 17, 4);
      disc(b, 0, 3, 0, 2, 12, PEARL);
      orb(b, 0, 17, 0, 3, AMBER, 0xfff6d0);
      break;
    }
    default: { // foot of a space elevator
      plaza(b);
      disc(b, 0, 0, 0, 7, 2, DECK);
      for (const [dx, dz] of DIRS) {
        for (let i = 0; i < 5; i++) { const o = 6 - i; b.box(dx ? dx * o - 1 : -1, 2 + i * 2, dz ? dz * o - 1 : -1, 2, 3, 2, PEARL); }
      }
      disc(b, 0, 11, 0, 3, 3, PEARL);
      disc(b, 0, 12, 0, 3, 1, GLOW);
      b.box(0, 14, 0, 1, 21, 1, CORE);
      disc(b, 0, 21, 0, 2, 3, 0xffffff, 1);
      ring(b, 0, 28, 0, 3, 1, GOLD);
      break;
    }
  }
};

const tomb: Gen = (b, { variant }) => {
  meadow(b);
  switch (variant % 3) {
    case 0: { // memory garden of lanterns
      paint(b, -2, -8, 4, 16, PEARL2, 0.05);
      for (const [x, z, h] of [[-5, -5, 5], [4, -5, 4], [-5, 2, 4], [4, 2, 5], [-1, -6, 7]]) { b.box(x, 0, z, 1, h, 1, PEARL); orb(b, x + 1, h, z + 1, 1); }
      bush(b, -7, -2, 0, BLOOM); bush(b, 5, -2, 0, BLOOM); tree(b, -8, 5); tree(b, 5, 5);
      disc(b, 0, 0, -3, 2, 2, PEARL2); b.box(-1, 2, -4, 2, 2, 2, 0xffffff, 0.95);
      break;
    }
    case 1: { // seed pods
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const cx = -5 + i * 5, cz = -4 + j * 7;
        disc(b, cx, 0, cz, 2, 2, PEARL); disc(b, cx, 2, cz, 2, 1, (i + j) % 2 ? AQUA : 0xffffff, (i + j) % 2 ? 0 : 0.9);
        dome(b, cx, 3, cz, 2, PANE);
      }
      paint(b, -8, -1, 16, 2, GLOW, 0.05);
      break;
    }
    default: { // spiral barrow with an eternal light
      disc(b, 0, 0, 0, 7, 2, MOSSY); disc(b, -1, 2, 0, 5, 2, LEAF); disc(b, -1, 4, -1, 4, 2, MOSSY); disc(b, 0, 6, -1, 2, 2, LEAF);
      ring(b, 0, 2, 0, 7, 1, PEARL);
      b.box(-2, 0, 6, 4, 3, 2, PEARL); onFace(b, { x: -2, z: 6, w: 4, d: 2 }, 'pz', 1, 0, 2, 2, GLOW);
      b.box(0, 8, -1, 1, 3, 1, PEARL); orb(b, 0, 11, -1, 1, AMBER);
      break;
    }
  }
};

const tower: Gen = (b, { level }) => {
  meadow(b);
  disc(b, 0, 0, 0, level >= 2 ? 6 : 4, 1, PEARL2);
  const h = [9, 15, 21, 26][level];
  disc(b, 0, 1, 0, 2, h, PEARL);
  b.box(-1, 2, 2, 2, h - 3, 1, GLOW);
  const saucers = level >= 3 ? [12, h - 2] : level === 2 ? [10, h - 2] : [h - 2];
  saucers.forEach((y, i) => {
    const r = i === saucers.length - 1 ? 3 + Math.min(level, 3) : 4;
    disc(b, 0, y, 0, r - 1, 1, SHADE);
    disc(b, 0, y + 1, 0, r, 1, 0xffffff, 1);
    disc(b, 0, y + 2, 0, r - 1, 2, AQUA);
    disc(b, 0, y + 4, 0, r - 1, 1, PEARL);
    if (r >= 5) ring(b, 0, y + 5, 0, r - 1, 1, LEAF);
  });
  const top = h + 3;
  dome(b, 0, top, 0, 2, PEARL);
  orb(b, 0, top + 2, 0, level >= 2 ? 2 : 1);
};

const holy_site: Gen = (b, { level }) => {
  meadow(b);
  if (level === 0) {
    paint(b, -6, -6, 12, 12, WATER, 0.05);
    for (const [dx, dz] of DIRS) petal(b, dx, dz, 5, 1, 0, 8, 4);
    disc(b, 0, 0, 0, 3, 2, PEARL2);
    orb(b, 0, 7, 0, 3);
    ring(b, 0, 9, 0, 5, 1, GOLD);
    b.box(-1, 2, -1, 2, 4, 2, PANE);
    return;
  }
  disc(b, 0, 0, 0, 8, 2, MOSSY);
  ring(b, 0, 2, 0, 8, 1, PEARL);
  b.oy = 2;
  cathedral(b, Math.max(0, level - 1));
  b.oy = 0;
  for (let i = 0; i < level + 1; i++) {
    const [x, z] = [[-7, 3], [5, 5], [5, -7], [-7, -6]][i];
    b.box(x, 3, z, 1, 6, 1, PEARL); b.box(x, 9, z, 2, 2, 2, GLOW);
  }
};

const ruin: Gen = (b, { variant }) => {
  paint(b, -7, -7, 14, 14, 0x62705c);
  const DULL = 0xb8c0b0, DEAD = 0x3c6460;
  const moss = (x: number, z: number, y = 0): void => { b.box(x, y, z, 2, 1, 2, 0x5d8f45); };
  switch (variant % 3) {
    case 0: { // cracked dome shell
      ring(b, 0, 0, 0, 7, 3, DULL, 0, 2);
      b.box(-6, 3, -4, 2, 4, 8, DULL); b.box(-4, 6, -4, 2, 3, 6, DULL); b.box(-2, 8, -4, 2, 2, 3, DULL);
      b.box(-3, 3, -7, 6, 3, 2, DULL); b.box(-2, 6, -6, 3, 2, 2, DULL);
      b.box(1, 0, 1, 4, 1, 3, DULL); b.box(3, 1, 2, 2, 1, 2, DEAD);
      moss(-6, -4, 7); moss(-1, 1); moss(4, -3); tree(b, -2, -3);
      break;
    }
    case 1: { // snapped stalk with its saucer fallen
      disc(b, -3, 0, -3, 2, 9, DULL); b.box(-4, 9, -4, 1, 2, 2, DULL);
      disc(b, 3, 0, 2, 5, 1, DULL); disc(b, 3, 1, 2, 4, 2, DEAD); disc(b, 2, 3, 1, 3, 1, DULL);
      ring(b, 2, 4, 1, 3, 1, 0x5d8f45);
      moss(-5, -5); moss(-6, 4); moss(5, -5); moss(-4, -2, 9);
      break;
    }
    default: { // cold reactor
      ring(b, -1, 0, -1, 6, 2, DULL, 0, 2);
      ring(b, -1, 2, -1, 6, 1, DEAD, 0, 2);
      b.box(-7, 3, -4, 2, 2, 5, DULL); b.box(2, 3, -7, 3, 2, 2, DULL);
      disc(b, -1, 0, -1, 3, 2, 0x2c3028);
      crystal(b, -1, 2, -1, 1, 0x4ca898, 0, GLOW);
      b.box(4, 0, 4, 4, 2, 2, DULL); b.box(-6, 0, 5, 2, 1, 2, DEAD);
      moss(3, 1); moss(-6, -6); moss(6, -2);
      break;
    }
  }
};

const banner: Gen = (b, { variant }) => {
  disc(b, 0, 0, 0, 3, 1, PEARL2);
  ring(b, 0, 1, 0, 2, 1, GLOW);
  b.box(0, 1, 0, 1, 12, 1, PEARL);
  b.box(1, 13, 0, 1, 4, 1, PEARL);
  b.box(2, 17, 0, 1, 2, 1, PEARL);
  b.box(3, 19, 0, 3, 1, 1, PEARL);
  b.box(5, 17, 0, 1, 2, 1, GLOW);
  const w = variant % 2 === 0 ? 5 : 4;
  b.box(1, 7, 0, w, 6, 1, 0xffffff, 1);
  b.box(1, 6, 0, w - 2, 1, 1, 0xffffff, 0.85);
  b.decal('pz', 1, 2, 9, w - 2, 2, CORE); b.decal('nz', 0, 2, 9, w - 2, 2, CORE);
};

export const FUSION: EraSet = {
  house, farm, pasture, lumber_camp, mine, dock, market, workshop, granary, shrine, temple, palace,
  fort, barracks, library, monument, tomb, tower, holy_site, ruin, banner,
};

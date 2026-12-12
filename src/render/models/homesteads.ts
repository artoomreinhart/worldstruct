// A house has a front (+z), a yard and a roof profile, even at the first settlement level.
// World-space orientation, small height changes and the owner's cloth dye come from the instance.
import type { VoxelBuilder } from './builder';
import type { Gen, Kit } from './kit';
import { kitFor } from './kits';
import { chimney, disc, gable, hip, windows } from './shapes';
import { barrel, haystack } from './animals';

const BEAM = 0x63412e, UMBER = 0x432e29, PLANK = 0xb57340, ROCK = 0x938679;
const REED = 0xd4a153, SUN = 0xf6cf76, PARCHMENT = 0xffe8b6, TILE = 0xbc5641;
const THATCH = [0xe3aa51, 0xce8742, 0xe0bd72, 0xb5713d];

function doorstep(b: VoxelBuilder, z: number, cover: boolean, stone: number): void {
  b.box(-2, 0, z, 4, 1, 2, stone);
  for (const x of [-2, 1]) b.box(x, 1, z, 1, 3, 1, BEAM);
  b.box(-2, 4, z, 4, 1, 1, PLANK);
  b.decal('pz', z + 0.12, -1, 1, 2, 3, UMBER);
  b.decal('pz', z + 0.19, -0.85, 1, 0.55, 2.6, 0x9c5130);
  if (cover) {
    b.box(-3, 5, z, 6, 1, 2, PARCHMENT, 0.72);
    b.box(-3, 4, z + 2, 6, 1, 1, 0xe7a155, 0.85);
    for (const x of [-3, 2]) b.box(x, 0, z + 2, 1, 4, 1, BEAM);
  }
}

function yard(b: VoxelBuilder, variant: number): void {
  if (variant === 0) {
    // Split timber with exposed end grain.
    b.box(-7, 0, 4, 3, 2, 3, BEAM);
    b.box(-6, 2, 4, 1, 1, 3, PLANK);
    for (const x of [-7, -5]) b.decal('pz', 7, x, 0.4, 1, 1, REED);
  } else if (variant === 1) {
    // A narrow vegetable bed.
    b.box(3, 0, 5, 5, 1, 2, 0x814830);
    b.box(3, 1, 5, 4, 1, 2, 0x619342);
    b.box(5, 2, 6, 1, 1, 1, 0xf09744);
  } else if (variant === 2) {
    barrel(b, -6, 5, 0, TILE);
    b.decal('py', 2, -5.7, 5.3, 1.4, 1.4, 0x6e392e);
    b.box(-4, 0, 6, 1, 1, 1, REED);
  } else {
    // Short wattle screen and a woven cloth.
    for (const x of [-7, -3]) b.box(x, 0, 6, 1, 4, 1, BEAM);
    b.box(-6, 1, 6, 3, 2, 1, 0xeec694, 0.8);
    b.decal('pz', 7, -6, 2.3, 3, 0.5, PARCHMENT);
  }
}

/** Hide and reed dwellings. The eave, smoke opening and door remain clear at village zoom. */
function hut(b: VoxelBuilder, k: Kit, level: number, v: number): void {
  const round = v === 0 || v === 2;
  const r = (v === 2 ? 4 : 5) + (level >= 2 ? 1 : 0);
  const h = 5 + level;
  const roof = k.style === 'yurt' ? [0xe3c895, 0xc7935e, 0xffdfaa, 0xdbc196][v] : THATCH[v];
  if (round) {
    disc(b, 0, 0, -1, r, 1, ROCK);
    disc(b, 0, 1, -1, r, h - 2, k.wall);
    disc(b, 0, h - 1, -1, r, 1, k.trim, 0.62);
    disc(b, 0, h, -1, r + 1, 1, BEAM);
    for (let i = 0; i < r; i++) {
      const radius = r + 1 - i;
      disc(b, 0, h + i + 1, -1, radius, 1, i === r - 1 ? BEAM : roof, i === 0 ? 0.25 : 0);
    }
    b.box(-1, h + r + 1, -2, 2, 1, 2, UMBER);
    b.smokeAt(0, h + r + 2, -1);
    for (const x of [-r, r - 1]) {
      b.decal(x < 0 ? 'nx' : 'px', x < 0 ? -r : r, -2, 2, 2, 1.5, UMBER);
      b.decal(x < 0 ? 'nx' : 'px', x < 0 ? -r - 0.08 : r + 0.08, -1.8, 2, 1, 0.85, SUN);
    }
    doorstep(b, r - 1, v === 2, ROCK);
  } else {
    const d = v === 1 ? 8 : 10;
    b.box(-r, 0, -d + 4, 2 * r, 1, d, ROCK);
    b.box(-r, 1, -d + 4, 2 * r, h - 1, d, k.wall);
    for (const x of [-r, r - 1]) {
      for (const z of [4 - d, 3]) b.box(x, 0, z, 1, h, 1, BEAM);
    }
    windows(b, -r, 4 - d, 2 * r, d, 2, UMBER, { h: 1.5, step: 4, skipDoor: true });
    b.box(-r - 1, h, 3 - d, 2 * r + 2, 1, d + 2, BEAM);
    if (v === 1) {
      const top = gable(b, -r - 1, h + 1, 3 - d, 2 * r + 2, d + 2, roof, { ridgeX: false, ridgeCol: BEAM });
      b.box(-1, top, -6, 2, 1, 12, k.wood);
      b.decal('pz', 5, -1, h + 2, 2, 1.5, UMBER);
    } else {
      hip(b, -r - 1, h + 1, 3 - d, 2 * r + 2, d + 2, roof, { capCol: UMBER });
    }
    doorstep(b, 4, v === 3, ROCK);
    // Cloth tie on the gable or under the eave.
    b.decal('pz', 5.12, -1.5, h, 3, 1, PARCHMENT, 0.92);
  }
}

/** Plastered courtyard homes in the Bronze Age, braced masonry in the Iron Age. */
function earlyHouse(b: VoxelBuilder, k: Kit, level: number, v: number, iron: boolean): void {
  const r = v === 2 ? 4 : 5;
  const d = v === 1 ? 8 : 10;
  const h = 6 + level * 2 + (iron ? 1 : 0);
  const clay = [0xd9915b, 0xf2c894, 0xe3a16d, 0xebad7c][v];
  const masonry = k.style === 'marble' || k.style === 'adobe' || k.style === 'stone';
  const trim = iron ? k.trim : BEAM;
  const flat = k.style === 'adobe' || (!iron && v % 2 === 0);
  b.box(-r, 0, 4 - d, r * 2, 1, d, ROCK);
  b.box(-r, 1, 4 - d, r * 2, h - 1, d, masonry || iron ? k.wall : clay);
  windows(b, -r, 4 - d, r * 2, d, 2, 0x31313a, { skipDoor: true, step: 4 });
  if (level >= 2) windows(b, -r, 4 - d, r * 2, d, h - 3, 0x31313a, { step: 4 });
  if (iron) for (const x of [-r, r - 1]) {
    for (const z of [4 - d, 3]) b.box(x, 0, z, 1, h, 1, trim);
  }
  b.box(-r - 1, h, 3 - d, r * 2 + 2, 1, d + 2, trim);
  if (flat) {
    b.box(-r, h + 1, 4 - d, r * 2, 1, d, clay);
    for (const x of [-r, r - 1]) b.box(x, h + 2, 4 - d, 1, 1, d, PARCHMENT);
    b.box(-r, h + 2, 3, r * 2, 1, 1, PARCHMENT, 0.45);
    b.box(-r, h + 2, 4 - d, r, v === 2 ? 4 : 2, 4, k.wall);
    b.box(-r, h + (v === 2 ? 6 : 4), 4 - d, r + 1, 1, 5, TILE);
  } else {
    const colour = iron ? [k.roof, TILE, 0x606883, k.roof][v] : THATCH[v];
    if (v === 3) hip(b, -r - 1, h + 1, 3 - d, 2 * r + 2, d + 2, colour, { capCol: BEAM, tint: 0.15 });
    else gable(b, -r - 1, h + 1, 3 - d, 2 * r + 2, d + 2, colour, { ridgeX: v !== 1, ridgeCol: BEAM, tint: 0.14 });
    if (iron) chimney(b, 2, h + 1, -3, 5, ROCK);
  }
  doorstep(b, 4, v % 2 === 0, ROCK);
  b.decal('pz', 5.11, -2, h, 4, 1, PARCHMENT, 0.9);
}

/** Kit roofs retain each culture's outline. Arcades, dormers, loggias and service wings
 * differentiate later periods without forcing every culture into a European town house. */
function townHouse(b: VoxelBuilder, k: Kit, level: number, v: number, era: number): void {
  const w = v === 1 ? 8 : v === 2 ? 12 : 10;
  const d = v === 2 ? 8 : 10;
  const h = 7 + 2 * level + (v === 1 ? 2 : 0);
  const top = k.hall(b, -w / 2, 4 - d, w, d, h, { storeys: level > 1 ? 2 : 1, ridgeX: v % 2 === 0 });
  const post = era === 3 ? 0xe8d8af : k.wood;
  const high = era === 5 && level >= 1;
  const y = high ? 6 : 5;
  const r = v === 0 ? 3 : 4;
  b.box(-2, 0, 4, 4, 1, 2, ROCK);
  if (era === 3 || high || v === 3) {
    const count = era === 3 ? 4 : 2;
    for (let n = 0; n < count; n++) {
      const x = Math.round(-r + n * ((2 * r - 1) / (count - 1)));
      b.box(x, 0, 6, 1, y, 1, post);
      if (era === 3) b.box(x, 0, 6, 1, 1, 1, ROCK);
    }
    b.box(-r, y, 4, 2 * r, 1, 3, era === 3 ? k.trim : k.wood, 0.2);
    if (high) {
      for (let x = -r; x < r; x += 2) b.box(x, y + 1, 6, 1, 1, 1, k.trim);
      b.box(-r, y + 2, 6, 2 * r, 1, 1, k.trim);
      b.box(-r + 1, y + 1, 5, 2, 1, 1, 0x598444);
    } else b.box(-r, y + 1, 4, 2 * r, 1, 2, era === 3 ? TILE : k.roof, 0.32);
  } else {
    b.box(-2, 4, 4, 4, 1, 2, k.wood);
    b.box(-2, 5, 4, 4, 1, 1, k.roof, 0.65);
    if (era === 4 && v % 2 === 0) {
      b.box(-2, h, 1, 4, 3, 3, k.wall);
      b.decal('pz', 4, -1, h + 1, 2, 1.5, 0x31313a);
      gable(b, -2, h + 3, 1, 4, 4, k.roof, { ridgeX: false, ridgeCol: k.trim });
    }
  }
  if (k.style !== 'pagoda' && k.style !== 'adobe' && k.style !== 'marble' && v !== 2)
    chimney(b, Math.floor(w / 2) - 2, h, -3, Math.max(3, top - h + (v === 1 ? 1 : 0)), ROCK);
  if (level === 3 && w <= 10) {
    b.box(-8, 0, -4, 3, 5, 6, k.wall);
    b.box(-8, 5, -4, 4, 1, 6, k.roof, 0.3);
    b.decal('nx', -8, -2, 2, 2, 2, UMBER);
  }
}

export const house: Gen = (b, { style, level, variant, era = 4 }) => {
  const k = kitFor(style);
  if (era === 0) hut(b, k, level, variant);
  else if (style === 'yurt') {
    const r = Math.min(6, 4 + Math.floor(level / 2) + variant % 2);
    const top = k.hall(b, -r, -r - 1, 2 * r, 2 * r, 6 + level * 2 + (era > 2 ? 1 : 0));
    if (variant >= 2 || era >= 3) doorstep(b, r - 1, variant >= 2, ROCK);
    if (era >= 4) b.box(-1, top - 2, -2, 2, 1, 2, k.trim, 0.8);
    if (era === 5) b.box(5, 0, -5, 3, 4, 4, 0xcf8650);
  } else if (era <= 2) earlyHouse(b, k, level, variant, era === 2);
  else townHouse(b, k, level, variant, era);
  yard(b, variant);
};

export const farm: Gen = (b, { style, level, variant }) => {
  const k = kitFor(style);
  // Amber grain, broad-leaf greens and flowering squash. Break up the rows with
  // irregular clumps rather than repeating the same alternating stripe over every plot.
  const [dark, leaf, tips] = [
    [0xb77a2e, 0xde9e36, 0xffda65],
    [0x497949, 0x84a845, 0xb8d955],
    [0x748040, 0xa79c41, 0xf18a31],
  ][variant];
  const longPorch = level >= 2 && (style === 'jungle' || style === 'marble');
  b.box(-7, 0, -7, 14, 1, 10, 0x865036);
  for (let row = 0; row < 4; row++) {
    const z = -7 + 3 * row;
    const len = row === 3 || (longPorch && row === 2) ? 8 : 13;
    const h = variant === 0 ? 2 : 1;
    b.box(-7, 1, z, len, h, 2, row % 2 ? leaf : dark);
    for (let x = 0; x < len - 1; x += 3) {
      b.box(x - 7, h + 1, z + ((x + row) & 1), 2, 1, 1, (x + row) % 3 ? tips : leaf);
    }
  }
  for (const x of [-8, -4, 0]) b.box(x, 0, 6, 1, 3, 1, BEAM);
  b.box(-8, 1, 6, 9, 1, 1, PLANK);
  if (level > 0) haystack(b, -4, 4);
  if (level >= 2) {
    // Leave room for the colonnade and the broader eaves of a pagoda.
    const span = style === 'pagoda' || style === 'jungle' ? 4 : 5;
    k.hall(b, 2, longPorch ? 0 : 2, span, longPorch ? 4 : span, level + 3, { noWindows: true });
    b.box(-2, 2, -3, 1, 4, 1, BEAM);
    b.box(-4, 5, -3, 5, 1, 1, PARCHMENT);
    b.box(-2, 6, -3, 1, 1, 1, SUN);
    b.box(-3, 7, -3, 3, 1, 1, BEAM);
  } else {
    // Open-sided harvest shelter.
    for (const x of [2, 6]) for (const z of [2, 6]) b.box(x, 0, z, 1, 4, 1, BEAM);
    b.box(2, 4, 2, 5, 1, 5, PLANK);
    gable(b, 1, 5, 1, 7, 7, variant === 0 ? 0xad5636 : REED, { ridgeX: variant !== 1, ridgeCol: BEAM });
    haystack(b, 4, 4);
  }
};

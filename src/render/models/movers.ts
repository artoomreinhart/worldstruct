// Moving things (all face +X): armies, settlers, caravans, ships, herds, predators, monsters.
import type { ModelKind } from '../contract';
import type { Gen } from './kit';
import type { VoxelBuilder } from './builder';
import { cone, disc, flag, gable } from './shapes';
import { person, spear } from './shapes';
import { bear, bigcat, bison, camel, cow, crate, deer, horse, mammoth, sack, sheep, wolf } from './animals';

const SKIN = 0xe0b48c, SKIN2 = 0xb98560, STEEL = 0x9aa2ac, HELM = 0xdde2ea;

function soldier(b: VoxelBuilder, x: number, z: number, o: { body?: number; shield?: boolean; spear?: boolean } = {}): void {
  person(b, x, z, { body: o.body ?? 0x7a828c, hat: HELM, head: SKIN, legs: 1 });
  if (o.shield !== false) {
    b.box(x + 2, 1, z, 1, 3, 2, 0xffffff, 1);
    b.box(x + 2, 2, z + 1, 1, 1, 1, 0xe0b848);
  }
  if (o.spear !== false) spear(b, x - 1, z, 0, 8);
}

const army: Gen = (b) => {
  // formation, front rank toward +x
  const rows: [number, number][] = [[2, -6], [2, -1], [-2, -6], [-2, -1]];
  for (const [x, z] of rows) soldier(b, x, z);
  // standard bearer + tall banner in the middle rank
  person(b, -3, 4, { body: 0x7a828c, hat: HELM, legs: 1 });
  b.box(-3, 1, 5, 1, 13, 1, 0x5a3d26);
  b.box(-2, 8, 5, 5, 5, 1, 0xffffff, 1);
  b.box(-1, 7, 5, 1, 1, 1, 0xffffff, 1); b.box(1, 7, 5, 1, 1, 1, 0xffffff, 1);
  b.decal('pz', 6, -1, 10, 3, 1, 0xe0b848); b.decal('nz', 5, -1, 10, 3, 1, 0xe0b848);
  b.box(-3, 14, 5, 1, 1, 1, 0xe0b848);
  soldier(b, 2, 4, { spear: false, shield: true });
};

const army_rebel: Gen = (b) => {
  const cols = [0x7a5a3a, 0x5a6a42, 0x8a6a52, 0x6a4a3a, 0x7a7a52];
  const pos: [number, number][] = [[2, -6], [-1, -2], [3, 1], [-4, -6], [-3, 3]];
  pos.forEach(([x, z], i) => {
    person(b, x, z, { body: cols[i], head: i % 2 ? SKIN : SKIN2, hat: i % 2 ? 0x4a3a2a : undefined, legs: 1 });
    if (i % 3 === 0) { // pitchfork
      b.box(x - 1, 0, z, 1, 7, 1, 0x7a5230); b.box(x - 2, 7, z, 3, 1, 1, 0x888a90); b.box(x - 2, 8, z, 1, 1, 1, 0x888a90); b.box(x, 8, z, 1, 1, 1, 0x888a90);
    } else if (i % 3 === 1) { // torch
      b.box(x + 2, 2, z, 1, 4, 1, 0x7a5230); b.box(x + 2, 6, z, 1, 1, 1, 0xf08a28); b.box(x + 2, 7, z, 1, 1, 1, 0xf8d040);
    } else { // scythe
      b.box(x - 1, 0, z, 1, 6, 1, 0x7a5230); b.box(x, 6, z, 3, 1, 1, 0xb8bcc4);
    }
  });
  // improvised flag: rag on a stick
  b.box(-6, 1, 1, 1, 10, 1, 0x5a3d26);
  b.box(-5, 6, 1, 4, 4, 1, 0x7a2a22);
  b.box(-4, 5, 1, 1, 1, 1, 0x7a2a22); b.box(-2, 5, 1, 1, 1, 1, 0x7a2a22);
  b.decal('pz', 2, -4, 7, 2, 2, 0x1a1210);
};

const settler: Gen = (b) => {
  // covered wagon
  b.box(-8, 1, -3, 7, 1, 5, 0x8a5d34);
  b.box(-8, 2, -3, 7, 1, 1, 0x6b4426); b.box(-8, 2, 1, 7, 1, 1, 0x6b4426);
  b.box(-7, 3, -3, 5, 3, 5, 0xefe6d0);
  b.box(-6, 6, -2, 3, 1, 3, 0xefe6d0);
  b.box(-7, 3, -3, 5, 1, 5, 0xffffff, 0.85);
  b.decal('px', -2, -2, 3, 3, 3, 0x6b5a40); // open front
  for (const [x, z] of [[-8, -4], [-4, -4], [-8, 2], [-4, 2]]) b.box(x, 0, z, 2, 2, 1, 0x3a2a1a);
  // ox
  cow(b, 0, -2, 0, 0x7a5a3a, 0x5a3e2a);
  b.box(-1, 2, -1, 1, 1, 1, 0x6b4426);
  // walkers with bundles
  person(b, 3, 3, { body: 0x6a8a4a, hat: 0xc8a050, legs: 1 });
  b.box(2, 2, 3, 1, 2, 2, 0xb89868);
  person(b, -2, 4, { body: 0x8a5a4a, legs: 1 });
};

const caravan: Gen = (b) => {
  const pack = (x: number, z: number, tintCloth: boolean) => {
    b.box(x + 1, 4, z - 1, 3, 2, 4, tintCloth ? 0xffffff : 0xb8482a, tintCloth ? 0.9 : 0);
    b.box(x + 1, 6, z, 2, 1, 2, 0xd8b050);
    b.box(x + 1, 3, z - 1, 3, 1, 4, 0x7a5a3a);
  };
  camel(b, -7, -4);
  pack(-7, -3, true);
  camel(b, 0, -1);
  pack(0, 0, false);
  horse(b, -5, 3, 0, 0x8a7a68);
  b.box(-4, 4, 3, 3, 2, 2, 0xc89a4a);
  person(b, 6, -1, { body: 0xe8e0cc, hat: 0xb83a2a, legs: 1 });
  b.box(5, 1, 0, 1, 6, 1, 0x7a5230); // walking staff
};

const missionary: Gen = (b) => {
  // robed figure with a standard
  b.box(-1, 0, -1, 3, 1, 3, 0xece4d0);
  b.box(-1, 1, -1, 3, 2, 3, 0xece4d0);
  b.box(-1, 0, -1, 3, 1, 3, 0xffffff, 1); // hem in faith colour
  b.box(-1, 3, -1, 3, 2, 3, 0xece4d0);
  b.box(-1, 3, -1, 3, 1, 3, 0xffffff, 0.9); // stole / sash
  b.box(-1, 5, -1, 3, 2, 3, SKIN);
  b.box(-1, 6, -1, 3, 1, 3, 0xece4d0); // hood
  b.box(3, 0, 0, 1, 11, 1, 0x7a5230);
  b.box(2, 7, 0, 3, 1, 1, 0xe0b848);
  b.box(3, 8, 0, 1, 3, 1, 0xe0b848);
  b.box(4, 8, 0, 3, 4, 1, 0xffffff, 1);
  b.decal('pz', 1, 5, 9, 1, 2, 0xe0b848); b.decal('nz', 0, 5, 9, 1, 2, 0xe0b848);
  // small follower
  person(b, -6, 2, { body: 0x8a7a5a, hat: 0x6a5a3a, legs: 1 });
  b.box(-4, 2, 3, 1, 2, 1, 0x4a3a2a);
};

const refugee: Gen = (b) => {
  const c = [0x7a6a58, 0x6a5a4a, 0x8a7a64, 0x5a5048];
  person(b, 0, -3, { body: c[0], hat: 0x5a4a3a, legs: 1, tall: 2 });
  b.box(-1, 2, -3, 1, 2, 2, 0xa8885a); // bundle
  person(b, -3, 1, { body: c[1], legs: 1, head: SKIN2 });
  b.box(-4, 2, 1, 1, 1, 2, 0x8a6a42);
  person(b, 3, 2, { body: c[2], legs: 0, tall: 2, head: SKIN });
  person(b, 1, 5, { body: c[3], legs: 0, tall: 1, head: SKIN });
  b.box(-3, 0, -6, 3, 2, 2, 0x8a6a42); b.box(-2, 2, -6, 2, 1, 2, 0xa8885a);
  b.box(5, 0, -4, 1, 3, 1, 0x7a5230);
};

const pilgrim: Gen = (b) => {
  const walker = (x: number, z: number, cloak: number, tintHat: boolean) => {
    b.box(x, 0, z, 2, 1, 2, 0x3a3030);
    b.box(x - 1, 1, z - 1, 4, 3, 3, cloak);
    b.box(x, 4, z, 2, 1, 2, SKIN);
    b.box(x - 1, 5, z - 1, 4, 1, 3, tintHat ? 0xffffff : 0x8a6a42, tintHat ? 0.8 : 0);
    b.box(x + 3, 0, z, 1, 7, 1, 0x7a5230);
    b.box(x + 3, 5, z + 1, 1, 2, 1, 0xd8b050);
  };
  walker(-5, -4, 0x6a5a48, true);
  walker(1, 1, 0x4a5a6a, false);
  b.box(3, 0, -4, 2, 1, 2, 0x6a5a40);
};

const ship: Gen = (b, { variant }) => {
  const HULL = 0x6b4426, HULL2 = 0x8a5a30, DECK = 0xb08850, WAKE = 0xe8f4fc;
  if (variant % 2 === 0) {
    // galley: long, narrow, oars, one tinted sail
    b.box(-7, 0, -2, 12, 1, 4, HULL);
    b.box(5, 0, -1, 2, 1, 2, HULL); b.box(7, 1, -1, 1, 1, 2, HULL2);
    b.box(-8, 1, -2, 1, 2, 4, HULL2);
    b.box(-7, 1, -3, 12, 1, 6, HULL2);
    b.box(5, 1, -2, 2, 1, 4, HULL2); b.box(7, 2, -1, 1, 2, 2, HULL2);
    b.box(-6, 2, -2, 10, 1, 4, DECK);
    b.box(-7, 2, -3, 12, 1, 1, HULL); b.box(-7, 2, 2, 12, 1, 1, HULL);
    for (let i = 0; i < 5; i++) { b.box(-5 + i * 2, 2, -4, 1, 1, 1, 0x5a3d26); b.box(-5 + i * 2, 2, 3, 1, 1, 1, 0x5a3d26); }
    b.box(-1, 3, -1, 1, 10, 1, 0x4a3320);
    b.box(-1, 5, -4, 1, 1, 8, 0x4a3320);
    b.box(-1, 6, -3, 1, 6, 6, 0xffffff, 1);
    b.box(-1, 5, -3, 1, 1, 6, 0xffffff, 1);
    b.decal('px', 0, -1, 8, 2, 2, 0xf4ecd8); b.decal('nx', -1, -1, 8, 2, 2, 0xf4ecd8);
    b.box(-8, 3, 0, 1, 2, 1, 0xe0b848);
    b.decal('py', 1, 7, -3, 2, 1, WAKE);
  } else {
    // cog: round hull with castles, tall tinted sail
    b.box(-6, 0, -3, 11, 1, 6, HULL);
    b.box(-7, 1, -4, 13, 2, 8, HULL2);
    b.box(6, 1, -2, 2, 2, 4, HULL2); b.box(7, 3, -1, 1, 1, 2, HULL2);
    b.box(-6, 3, -3, 11, 1, 6, DECK);
    b.box(-7, 3, -4, 13, 1, 1, HULL); b.box(-7, 3, 3, 13, 1, 1, HULL);
    b.box(-7, 4, -4, 3, 3, 8, HULL2); // stern castle
    b.box(5, 4, -3, 2, 2, 6, HULL2); // fore castle
    b.decal('py', 7, -7, -4, 3, 8, 0xc09a60);
    b.box(-1, 4, -1, 2, 11, 2, 0x4a3320);
    b.box(-1, 7, -5, 2, 1, 10, 0x4a3320);
    b.box(-1, 8, -4, 1, 6, 8, 0xffffff, 1);
    b.decal('px', 0, -2, 9, 4, 4, 0xf4ecd8);
    b.decal('nx', -1, -2, 9, 4, 4, 0xf4ecd8);
    b.box(-1, 15, -1, 2, 1, 2, 0x4a3320);
    flag(b, -6, 7, 0, 5, 0xffffff, 3, 2);
    b.decal('py', 1, -8, -4, 1, 8, WAKE); b.decal('py', 1, 7, -3, 2, 1, WAKE);
  }
};

const herd: Gen = (b, { variant }) => {
  const v = variant % 6;
  const at = (arr: [number, number][], fn: (x: number, z: number, i: number) => void) => arr.forEach(([x, z], i) => fn(x, z, i));
  switch (v) {
    case 0: at([[-7, -6], [-1, -3], [-5, 1], [1, 4]], (x, z, i) => deer(b, x, z, 0, i !== 2)); break;
    case 1: at([[-7, -6], [-1, -4], [-5, 0], [1, 3]], (x, z, i) => sheep(b, x, z, 0, i === 2 ? 0x3a3636 : 0xf2efe6)); break;
    case 2: at([[-8, -6], [-2, -2], [-7, 2]], (x, z) => bison(b, x, z)); break;
    case 3: at([[-8, -6], [-1, -3], [-6, 2]], (x, z, i) => horse(b, x, z, 0, [0x7a4a2a, 0xe8e2d4, 0x2a2018][i])); break;
    case 4: at([[-8, -6], [-1, -2], [-7, 2]], (x, z, i) => camel(b, x, z, 0, i === 1 ? 0xd8b070 : 0xc79a5a)); break;
    default: at([[-8, -7], [-1, -3], [-7, 1]], (x, z, i) => mammoth(b, x, z, 0, i === 2 ? 0x8a6a54 : 0x7a5a44)); break;
  }
};

const predator: Gen = (b, { variant }) => {
  switch (variant % 3) {
    case 0:
      wolf(b, -7, -5); wolf(b, -1, -1, 0, 0x6a6c74); wolf(b, -6, 2, 0, 0xa0a2aa);
      break;
    case 1:
      bear(b, -5, -2); bear(b, 3, 3, 0, 0x7a5a3a);
      b.box(4, 0, 3, 1, 1, 1, 0x3a2416);
      break;
    default:
      bigcat(b, -5, -3); bigcat(b, 1, 3, 0, 0xe8e0c8, 0x3a3a3a);
      break;
  }
};

const monster: Gen = (b, { variant }) => {
  if (variant % 2 === 0) {
    // ogre with a club
    const G = 0x6a9a4a, G2 = 0x587f3c;
    b.box(-3, 0, -3, 3, 5, 3, G2); b.box(0, 0, 1, 3, 5, 3, G2);
    b.box(-1, 4, -4, 6, 1, 8, 0x6a4a2a); // belt/loincloth
    b.box(-2, 5, -4, 6, 5, 8, G);
    b.box(-2, 8, -4, 1, 2, 8, G2);
    b.box(-3, 5, -6, 3, 5, 2, G); b.box(-3, 5, 4, 3, 5, 2, G);
    b.box(-1, 10, -2, 4, 3, 4, G);
    b.box(3, 11, -2, 1, 1, 1, 0xff4020); b.box(3, 11, 1, 1, 1, 1, 0xff4020);
    b.box(3, 9, -1, 1, 1, 2, 0xf0e8d0);
    b.box(-1, 13, -2, 4, 1, 4, 0x4a3a2a);
    // club in the +z hand
    b.box(-3, 1, 6, 1, 8, 1, 0x7a5230); b.box(-4, 8, 5, 3, 3, 3, 0x6a4a2a);
    b.box(-4, 9, 5, 3, 1, 3, 0x888a90);
    b.decal('px', 4, -1, 10, 2, 1, 0xff4020);
  } else {
    // small dragon: coiled body, wings, spiked tail
    const R = 0xb03a2a, R2 = 0x8a2a20, BELLY = 0xe0b050;
    b.box(-4, 0, -2, 2, 2, 1, R2); b.box(-4, 0, 1, 2, 2, 1, R2); b.box(2, 0, -2, 2, 2, 1, R2); b.box(2, 0, 1, 2, 2, 1, R2);
    b.box(-5, 2, -2, 10, 3, 4, R);
    b.box(-5, 2, -2, 10, 1, 4, BELLY);
    b.box(5, 4, -1, 2, 3, 2, R); b.box(6, 6, -1, 2, 3, 2, R);
    b.box(7, 8, -1, 3, 2, 2, R); b.box(10, 8, 0, 1, 1, 1, 0xf5c035);
    b.box(8, 10, -1, 1, 1, 1, 0xe0e0d0); b.box(8, 10, 0, 1, 1, 1, 0xe0e0d0);
    b.box(9, 9, -1, 1, 1, 1, 0xf5c035);
    b.box(-8, 3, -1, 3, 2, 2, R); b.box(-10, 4, -1, 2, 1, 2, R2); b.box(-11, 5, 0, 1, 2, 1, R2);
    for (const s of [-1, 1]) {
      const z = s < 0 ? -9 : 4;
      b.box(-3, 5, s * 3 + (s < 0 ? -1 : 0), 4, 1, 1, R2);
      b.box(-4, 6, z, 6, 1, 5, R2); b.box(-3, 7, z + (s < 0 ? 0 : 1), 5, 1, 4, R);
      b.box(-2, 8, z + (s < 0 ? 0 : 2), 3, 1, 3, R2);
    }
  }
};

export const MOVER_GENS: Partial<Record<ModelKind, Gen>> = {
  army, army_rebel, settler, caravan, missionary, refugee, pilgrim, ship, herd, predator, monster,
};
void cone; void disc; void gable; void crate; void sack;

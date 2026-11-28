// Civic / religious / military structures composed from the per-style Kit primitives.
import type { ModelKind } from '../contract';
import type { Gen } from './kit';
import { kitFor } from './kits';
import { crenels, dome, disc, flag, cone, bandAll } from './shapes';

const PLINTH = 0xb4b0a4, PLINTH2 = 0x9a968a, GOLD = 0xe0b848, WOOD = 0x8a5d34, WOOD2 = 0x6b4426, STRAW = 0xe0c070;

const shrine: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  b.box(-6, 0, -6, 12, 1, 12, PLINTH);
  b.box(-4, 1, 6, 8, 1, 1, PLINTH2);
  b.oy = 1;
  const s = level >= 2 ? 7 : 6;
  const top = K.hall(b, -Math.floor(s / 2), -Math.floor(s / 2) - 1, s, s, 4 + (level >= 1 ? 1 : 0));
  K.finial(b, 0, 0, top, 1 + (level >= 3 ? 1 : 0));
  b.oy = 0;
  // lanterns / braziers at the plinth corners
  for (const [x, z] of [[-6, 5], [5, 5]]) {
    b.box(x, 1, z, 1, 3, 1, WOOD2);
    b.box(x, 4, z, 1, 1, 1, 0xf5c035);
  }
  if (level >= 2) flag(b, -6, 1, -6, 8);
  if (level >= 3) flag(b, 5, 1, -6, 8);
  if (style === 'pagoda') {
    // torii gate
    b.box(-4, 1, 7, 1, 6, 1, 0xb42b2b); b.box(3, 1, 7, 1, 6, 1, 0xb42b2b);
    b.box(-5, 6, 7, 10, 1, 1, 0x33425a, 0.6); b.box(-4, 4, 7, 8, 1, 1, 0xb42b2b);
  }
};

const temple: Gen = (b, { style, level }) => kitFor(style).temple(b, level);

const palace: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const plinth = () => { b.box(-8, 0, -8, 16, 1, 16, PLINTH); b.oy = 1; };
  if (level === 0) {
    const top = K.hall(b, -6, -4, 12, 8, 6, { ridgeX: true });
    flag(b, 3, 0, 5, 9);
    K.finial(b, 0, 0, top, 1);
  } else if (level === 1) {
    plinth();
    const top = K.hall(b, -7, -4, 10, 8, 7, { storeys: 2, ridgeX: true });
    K.tower(b, 5, -4, 2, 0, 10, { flag: true });
    K.finial(b, -2, 0, top, 1);
    b.oy = 0;
    b.box(-3, 1, 5, 6, 1, 2, PLINTH2);
  } else if (level === 2) {
    plinth();
    K.hall(b, -7, -7, 14, 7, 9, { storeys: 2, ridgeX: true });
    K.hall(b, -8, -1, 5, 6, 6, { ridgeX: false });
    K.hall(b, 3, -1, 5, 6, 6, { ridgeX: false });
    K.tower(b, -6, 6, 2, 0, 9, { flag: true });
    K.tower(b, 6, 6, 2, 0, 9, { flag: true });
    K.finial(b, 0, -4, 12, 2);
    b.oy = 0;
  } else {
    // landmark: walled palace with corner towers, tall great hall and a golden crown
    b.box(-8, 0, -8, 16, 1, 16, PLINTH);
    b.oy = 1;
    K.ring(b, -8, -8, 16, 16, 4, 4);
    K.hall(b, -5, -5, 10, 8, 12, { storeys: 2, ridgeX: true });
    const heavy = style === 'pagoda' || style === 'jungle';
    for (const [x, z] of heavy ? [[-6, 6], [6, 6], [6, -6]] : [[-6, -6], [6, -6], [-6, 6], [6, 6]]) K.tower(b, x, z, 2, 0, 9, { flag: true });
    
    b.oy = 0;
    flag(b, 0, 1, 7, 7);
    b.box(-3, 1, 8, 6, 1, 1, PLINTH2);
  }
};

const fort: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const rs = [14, 14, 16, 16][level];
  const h = [3, 4, 4, 5][level];
  const o = -rs / 2;
  K.ring(b, o, o, rs, rs, h, 4);
  if (level === 0) {
    K.hall(b, -3, -3, 6, 6, 4, { noWindows: true });
  } else if (level === 1) {
    K.tower(b, o + 2, o + rs - 3, 2, 0, 7, {});
    K.tower(b, o + rs - 3, o + rs - 3, 2, 0, 7, {});
    K.hall(b, -3, -5, 6, 6, 5, { noWindows: true });
  } else if (level === 2) {
    const heavy = style === 'pagoda' || style === 'jungle' || style === 'timber';
    for (const [x, z] of heavy ? [[o + rs - 3, o + 2], [o + 2, o + rs - 3], [o + rs - 3, o + rs - 3]] : [[o + 2, o + 2], [o + rs - 3, o + 2], [o + 2, o + rs - 3], [o + rs - 3, o + rs - 3]]) K.tower(b, x, z, 2, 0, 8, { flag: x > 0 && z < 0 });
    K.hall(b, -4, -4, 8, 7, 6, { noWindows: true });
  } else {
    const heavy = style === 'pagoda' || style === 'jungle' || style === 'timber';
    for (const [x, z] of heavy ? [[o + rs - 3, o + 2], [o + 2, o + rs - 3], [o + rs - 3, o + rs - 3]] : [[o + 2, o + 2], [o + rs - 3, o + 2], [o + 2, o + rs - 3], [o + rs - 3, o + rs - 3]]) K.tower(b, x, z, 2, 0, 10, { flag: true });
    K.tower(b, heavy ? -2 : 0, heavy ? -4 : -2, heavy ? 2 : 3, 0, heavy ? 12 : 13, { flag: true });
  }
};

const barracks: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  K.hall(b, -7, -7, 13, 6, 5 + (level >= 2 ? 1 : 0), { ridgeX: true });
  if (level >= 1) K.hall(b, 2, -1, 5, 7, 5, { ridgeX: false, door: false });
  if (level >= 3) K.tower(b, -6, 1, 2, 0, 9, { flag: true });
  // training dummy
  const dx = level >= 1 ? -3 : 2;
  b.box(dx, 0, 3, 1, 5, 1, WOOD2);
  b.box(dx - 1, 3, 3, 3, 1, 1, WOOD);
  b.box(dx - 1, 5, 2, 3, 2, 3, STRAW);
  b.box(dx + 1, 2, 4, 1, 2, 1, 0xa06a36); // shield on dummy
  // weapon rack
  b.box(-8, 0, 4, 5, 1, 1, WOOD2); b.box(-8, 4, 4, 5, 1, 1, WOOD2); b.box(-8, 0, 4, 1, 5, 1, WOOD2); b.box(-4, 0, 4, 1, 5, 1, WOOD2);
  for (let i = 0; i < 4; i++) { b.box(-7 + i, 1, 5, 1, 6, 1, 0x7a5230); b.box(-7 + i, 7, 5, 1, 1, 1, 0xe6eaf0); }
  flag(b, 4, 0, 6, 11, 0xcc3333);
  b.decal('py', 0, -8, 0, 16, 1, 0xc8b078);
};

const library: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const w = [8, 10, 12, 12][level];
  b.box(-8, 0, -8, 16, 1, 16, PLINTH);
  b.oy = 1;
  K.hall(b, -Math.floor(w / 2), 0, w, 6, 5 + (level >= 2 ? 1 : 0), { noWindows: false });
  // rotunda with a dome behind the hall
  const r = level === 0 ? 3 : 4;
  const dh = 5 + level;
  disc(b, 0, 0, -5, r, dh, K.wall);
  bandAll(b, -r, -5 - r, r * 2, r * 2, dh - 1, 1, K.trim);
  const tint = style === 'marble' ? 0 : 0.6;
  const col = style === 'marble' ? GOLD : K.roof;
  const top = dome(b, 0, dh, -5, r, col, tint);
  b.box(0, top, -5, 1, 2, 1, GOLD);
  for (let i = 0; i < 6; i++) b.decal('pz', -5 + r, -r + 1 + (i % 3) * 2, 1 + Math.floor(i / 3) * 2, 1, 2, [0xb04a3a, 0x3a6ab0, 0x4aa05a, 0xd0a030][i % 4]);
  if (level >= 2) K.hall(b, -8, -7, 4, 5, 5, { noWindows: true, door: false });
  if (level >= 3) {
    const t = dome(b, 5, 7, 4, 2, col, tint);
    b.box(5, t, 4, 1, 1, 1, GOLD);
    b.box(3, 1, 3, 4, 6, 4, K.wall);
  }
  b.oy = 0;
};

const tower: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const half = level >= 2 ? 3 : 2;
  const h = [8, 11, 13, 16][level];
  if (level >= 2) K.ring(b, -8, -8, 16, 16, 2, 4);
  K.tower(b, 0, level >= 2 ? -1 : 0, half, 0, h, { flag: true });
  if (level === 1) b.box(3, 0, 3, 3, 2, 3, 0x7a5a38);
  void crenels;
};

const holy_site: Gen = (b, { style, level }) => {
  const K = kitFor(style);
  const STONE = 0x9a9ca3, STONE2 = 0x82848b;
  if (level === 0) {
    // sacred stone circle with a glowing altar and the faith's banner
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.round(Math.cos(a) * 6) - 1, z = Math.round(Math.sin(a) * 6) - 1;
      b.box(x, 0, z, 2, 4 + (i % 3), 2, i % 2 ? STONE : STONE2);
    }
    b.box(-2, 0, -2, 4, 2, 4, STONE2);
    b.box(-1, 2, -1, 2, 1, 2, GOLD);
    b.box(0, 3, 0, 1, 1, 1, 0xfff0a0);
    flag(b, 0, 3, 0, 6);
    return;
  }
  b.box(-8, 0, -8, 16, 1, 16, PLINTH);
  b.oy = level >= 2 ? 1 : 1;
  K.temple(b, level + 1 > 3 ? 3 : level + 1);
  b.oy = 0;
  if (level >= 2) K.ring(b, -8, -8, 16, 16, 2, 4);
  for (const [x, z] of [[-7, 6], [6, 6]]) {
    b.box(x, 1, z, 1, 3, 1, WOOD2);
    b.box(x - 1, 4, z - 1, 3, 1, 3, 0x55575e);
    b.box(x, 5, z, 1, 1, 1, 0xf5c035);
  }
  if (level >= 3) { flag(b, -7, 1, -7, 10); flag(b, 6, 1, -7, 10); }
  void cone; void WOOD;
};

export const CIVIC_GENS: Partial<Record<ModelKind, Gen>> = { shrine, temple, palace, fort, barracks, library, tower, holy_site };

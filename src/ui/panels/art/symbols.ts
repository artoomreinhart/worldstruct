// Holy symbols (24x24), culture emblems (16x16) and small entity icons.

import { cached, Grid, mix, mulberry32, shade, lum } from './grid';

const INK = 0x14100e;

type Draw = (g: Grid, c: number, d: number, rnd: () => number) => void;

const SYMBOLS: Record<string, Draw> = {
  sun(g, c, d) {
    g.disc(12, 12, 4.6, 4.6, c);
    g.disc(12, 12, 2.4, 2.4, shade(c, 0.35));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.line(12 + Math.cos(a) * 6.4, 12 + Math.sin(a) * 6.4, 12 + Math.cos(a) * (i % 2 ? 8.4 : 10), 12 + Math.sin(a) * (i % 2 ? 8.4 : 10), c);
    }
    void d;
  },
  eye(g, c, d) {
    for (let x = 2; x <= 21; x++) {
      const t = (x + 0.5 - 12) / 10;
      const hh = 6.2 * (1 - t * t);
      for (let y = Math.round(12 - hh); y <= Math.round(12 + hh * 0.9); y++) g.px(x, y, mix(c, 0xffffff, 0.78));
      g.px(x, Math.round(12 - hh), c);
      g.px(x, Math.round(12 + hh * 0.9), c);
    }
    g.disc(12, 12, 3.6, 3.6, c);
    g.disc(12, 12, 1.8, 1.8, d);
    g.px(11, 10, 0xffffff);
    g.line(12, 2, 12, 4, c);
    g.line(6, 3, 7, 5, c);
    g.line(18, 3, 17, 5, c);
  },
  tree(g, c, d) {
    g.rect(11, 12, 2, 9, shade(c, -0.35));
    g.line(12, 15, 8, 12, shade(c, -0.35));
    g.line(12, 15, 16, 12, shade(c, -0.35));
    g.disc(12, 8, 6, 5, c);
    g.disc(7.5, 10, 3.5, 3, c);
    g.disc(16.5, 10, 3.5, 3, c);
    g.disc(10, 6, 2.5, 2, shade(c, 0.25));
    g.hline(8, 16, 21, shade(c, -0.35));
    void d;
  },
  spiral(g, c) {
    let px = -1;
    let py = -1;
    for (let t = 0; t < 36; t += 0.15) {
      const r = 1 + t * 0.29;
      const x = Math.round(12 + Math.cos(t * 0.55) * r);
      const y = Math.round(12 + Math.sin(t * 0.55) * r);
      if (x !== px || y !== py) g.px(x, y, c);
      px = x;
      py = y;
    }
    g.disc(12, 12, 1.2, 1.2, shade(c, 0.3));
  },
  moons(g, c) {
    // two crescents facing each other
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 24; x++) {
        const l = Math.hypot(x + 0.5 - 8, y + 0.5 - 12) <= 6.4 && Math.hypot(x + 0.5 - 10.6, y + 0.5 - 12) > 5.6;
        const r = Math.hypot(x + 0.5 - 16, y + 0.5 - 12) <= 6.4 && Math.hypot(x + 0.5 - 13.4, y + 0.5 - 12) > 5.6;
        if (l || r) g.px(x, y, c);
      }
    g.px(12, 3, shade(c, 0.4));
    g.px(12, 21, shade(c, 0.4));
  },
  flame(g, c) {
    for (let y = 2; y <= 21; y++) {
      const t = (y - 2) / 19;
      const hw = t < 0.5 ? 6.5 * Math.pow(t / 0.5, 0.9) : 6.5 * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.5) / 0.5, 2.2)));
      const sway = Math.sin(t * 5) * 1.3 * (1 - t);
      for (let x = 0; x < 24; x++) if (Math.abs(x + 0.5 - 12 - sway) <= hw) g.px(x, y, t > 0.55 ? shade(c, 0.1) : c);
    }
    g.disc(12, 16.5, 2.6, 3.4, shade(c, 0.5));
    g.disc(12, 17.5, 1.2, 1.8, 0xfff2c8);
  },
  hand(g, c) {
    g.rect(8, 12, 9, 8, c);
    g.rect(9, 20, 7, 2, shade(c, -0.2));
    for (const [x, h] of [[8, 6], [11, 9], [14, 8], [17, 6]] as const) g.rect(x - (x === 17 ? 1 : 0), 12 - h, 2, h, c);
    g.line(8, 16, 4, 11, c);
    g.line(8, 17, 4, 12, c);
    g.disc(12.5, 16, 1.4, 1.4, shade(c, 0.4));
  },
  wheel(g, c) {
    g.ring(12, 12, 9.4, 2, c);
    g.ring(12, 12, 3.6, 3, c);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.line(12 + Math.cos(a) * 3, 12 + Math.sin(a) * 3, 12 + Math.cos(a) * 8, 12 + Math.sin(a) * 8, c);
      g.px(12 + Math.cos(a) * 10.4, 12 + Math.sin(a) * 10.4, shade(c, 0.3));
    }
  },
  mountain(g, c) {
    const tri = (cx: number, top: number, hw: number, base: number, col: number): void => {
      for (let y = top; y <= base; y++) {
        const w = ((y - top) / (base - top)) * hw;
        for (let x = Math.ceil(cx - w); x <= Math.floor(cx + w); x++) g.px(x, y, x > cx + w * 0.2 ? shade(col, -0.25) : col);
      }
    };
    tri(8, 8, 8, 20, shade(c, -0.1));
    tri(15, 4, 8, 20, c);
    for (let y = 4; y <= 7; y++) g.hline(Math.round(15 - (y - 3) * 0.9), Math.round(15 + (y - 3) * 0.9), y, 0xf2f2ee);
    g.disc(20, 5, 1.8, 1.8, shade(c, 0.4));
    g.hline(3, 21, 21, shade(c, -0.3));
  },
  serpent(g, c) {
    for (let t = 0; t < 1; t += 0.008) {
      const y = 20 - t * 17;
      const x = 12 + Math.sin(t * Math.PI * 3) * 6 * (1 - t * 0.3);
      const r = 1.9 - t * 0.7;
      g.disc(x, y, r, r, (Math.floor(t * 40) % 2) ? c : shade(c, -0.18));
    }
    g.disc(12 + Math.sin(Math.PI * 3) * 4.2, 3.4, 2.4, 2, c);
    g.px(11, 3, 0xffee66);
    g.px(14, 3, 0xffee66);
    g.px(13, 6, 0xd04040);
    g.px(13, 7, 0xd04040);
  },
  stars(g, c) {
    const star = (x: number, y: number, r: number): void => {
      g.px(x, y, shade(c, 0.35));
      for (let k = 1; k <= r; k++) {
        g.px(x - k, y, c);
        g.px(x + k, y, c);
        g.px(x, y - k, c);
        g.px(x, y + k, c);
      }
    };
    star(12, 8, 4);
    star(5, 15, 2);
    star(18, 16, 3);
    star(8, 4, 1);
    star(19, 6, 1);
    star(12, 20, 1);
  },
};

const BY_KIND: Record<string, string[]> = {
  animism: ['tree', 'hand', 'serpent', 'mountain'],
  ancestor_worship: ['hand', 'flame', 'tree', 'mountain'],
  polytheism: ['sun', 'wheel', 'moons', 'stars', 'flame'],
  henotheism: ['sun', 'flame', 'mountain', 'moons'],
  monotheism: ['sun', 'eye', 'stars', 'flame'],
  dualism: ['moons', 'eye', 'serpent'],
  pantheism: ['spiral', 'tree', 'wheel', 'mountain'],
  philosophy: ['wheel', 'spiral', 'eye', 'stars'],
  mystery_cult: ['serpent', 'eye', 'flame', 'moons', 'spiral'],
};
const ALL = Object.keys(SYMBOLS);

export function symbolName(kind: string, seed: number): string {
  const list = BY_KIND[kind] ?? ALL;
  return list[Math.abs(seed | 0) % list.length];
}

/** 26x26 holy symbol medallion in the faith colour. */
export function symbolUrl(kind: string, seed: number, color: number): string {
  return cached(`sym|${kind}|${seed}|${color}`, () => {
    const rnd = mulberry32(seed + 11);
    const c = lum(color) < 0.3 ? shade(color, 0.35) : color;
    const g = new Grid(26, 26);
    const m = new Grid(26, 26);
    m.disc(13, 13, 12.2, 12.2, mix(color, 0x10131c, 0.82));
    m.ring(13, 13, 12.2, 1.1, shade(color, -0.2));
    g.blit(m, 0, 0);
    const s = new Grid(24, 24);
    SYMBOLS[symbolName(kind, seed)](s, c, mix(color, 0x000000, 0.7), rnd);
    // dark edge for legibility
    const edge = s.maskOf(INK);
    edge.outline(INK);
    g.blit(edge, 1, 1);
    g.blit(s, 1, 1);
    g.outline(INK);
    return g.toUrl();
  });
}

const PATTERNS: Draw[] = [
  (g, c) => { for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x++) g.px(x, y + (Math.abs((x % 8) - 4) < 4 ? Math.abs((x % 8) - 4) % 4 : 0), c); }, // zigzag
  (g, c) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x + y) % 6 === 0 || (x - y + 64) % 6 === 0) g.px(x, y, c); }, // diamonds
  (g, c) => { for (let y = 2; y < 16; y += 4) for (let x = 2; x < 16; x += 4) g.rect(x, y, 2, 2, c); }, // dots
  (g, c) => { for (let x = 1; x < 16; x += 3) g.vline(x, 0, 15, c); }, // stripes
  (g, c) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.floor(x / 4 + y / 4) % 2 === 0) g.px(x, y, c); }, // checker
  (g, c) => { for (let k = 0; k < 4; k++) for (let i = 0; i < 8; i++) { g.px(8 - i, 3 + k * 4 + Math.floor(i / 2), c); g.px(8 + i, 3 + k * 4 + Math.floor(i / 2), c); } }, // chevrons
  (g, c) => { for (let r = 2; r < 12; r += 3) g.ring(8, 8, r, 1, c); }, // concentric
  (g, c) => { for (let y = 1; y < 16; y += 5) for (let x = (y % 2) * 3; x < 16; x += 6) { g.px(x + 1, y, c); g.line(x, y + 3, x + 2, y + 3, c); g.px(x + 1, y + 1, c); g.px(x + 1, y + 2, c); } }, // triangles
];

/** 18x18 culture emblem: a woven pattern in the culture colour. */
export function emblemUrl(seed: number, color: number): string {
  return cached(`em|${seed}|${color}`, () => {
    const base = lum(color) < 0.25 ? shade(color, 0.3) : color;
    const g = new Grid(18, 18);
    const f = new Grid(16, 16);
    f.rect(0, 0, 16, 16, shade(base, -0.28));
    PATTERNS[Math.abs(seed) % PATTERNS.length](f, shade(base, 0.22), 0, () => 0);
    f.rect(0, 0, 16, 1, shade(base, 0.35));
    f.rect(0, 15, 16, 1, shade(base, -0.5));
    g.blit(f, 1, 1);
    g.outline(INK);
    return g.toUrl();
  });
}

// ---- small entity icons (14x14) ----
export function settlementIconUrl(tier: number, color: number, ruined = false): string {
  return cached(`si|${tier}|${color}|${ruined}`, () => {
    const g = new Grid(16, 14);
    const roof = ruined ? 0x555555 : lum(color) < 0.2 ? shade(color, 0.3) : color;
    const wall = ruined ? 0x777068 : 0xd8cdb0;
    const dark = shade(wall, -0.3);
    const house = (x: number, y: number, w: number, h: number): void => {
      g.rect(x, y + 3, w, h - 3, wall);
      g.vline(x + w - 1, y + 3, y + h - 1, dark);
      for (let i = 0; i < 3; i++) g.hline(x - 1 + i, x + w - i, y + 2 - i, i === 2 ? shade(roof, 0.2) : roof);
      g.px(x + 1, y + h - 2, 0x3a2a1a);
    };
    if (tier <= 0) {
      for (let i = 0; i < 6; i++) g.hline(8 - i, 7 + i, 12 - i * 2 + 1 > 2 ? 11 - i * 2 : 1, roof);
      g.px(8, 11, 0x1a1210);
    } else if (tier === 1) house(4, 4, 8, 9);
    else if (tier === 2) { house(1, 6, 6, 7); house(8, 4, 7, 9); }
    else {
      g.rect(3, 6, 10, 7, wall);
      g.rect(1, 3, 4, 10, wall);
      g.rect(11, 3, 4, 10, wall);
      for (const x of [1, 3, 11, 13]) g.px(x, 2, wall);
      g.hline(2, 4, 1, roof); g.hline(12, 14, 1, roof);
      for (const x of [3, 5, 7, 9]) if (x > 3 && x < 11) g.px(x, 5, wall);
      g.rect(6, 9, 4, 4, 0x3a2a1a);
      g.vline(12, 3, 12, dark);
      if (tier >= 4) { g.disc(8, 4, 3, 3, roof); g.vline(8, 0, 1, 0xe8c170); }
    }
    g.outline(INK);
    return g.toUrl();
  });
}

export function warIconUrl(): string {
  return cached('wi', () => {
    const g = new Grid(14, 14);
    g.line(1, 1, 12, 12, 0xd8dce4);
    g.line(12, 1, 1, 12, 0xd8dce4);
    g.line(2, 1, 12, 11, 0x9aa0ac);
    g.line(11, 1, 1, 11, 0x9aa0ac);
    g.px(0, 12, 0x8a5a2a); g.px(1, 11, 0x8a5a2a); g.px(13, 12, 0x8a5a2a); g.px(12, 11, 0x8a5a2a);
    g.rect(5, 5, 4, 4, 0xd9573f);
    g.outline(INK);
    return g.toUrl();
  });
}

export function armyIconUrl(color: number): string {
  return cached(`ai|${color}`, () => {
    const g = new Grid(14, 14);
    const c = lum(color) < 0.2 ? shade(color, 0.3) : color;
    g.vline(3, 0, 13, 0xb8a888);
    g.rect(4, 1, 8, 5, c);
    g.rect(4, 5, 8, 1, shade(c, -0.3));
    g.rect(5, 8, 7, 3, 0x9aa5b4);
    g.hline(5, 11, 11, 0x6a7484);
    g.outline(INK);
    return g.toUrl();
  });
}

export function dotIconUrl(color: number): string {
  return cached(`di|${color}`, () => {
    const g = new Grid(10, 10);
    g.disc(5, 5, 3.6, 3.6, color);
    g.px(3, 3, shade(color, 0.4));
    g.outline(INK);
    return g.toUrl();
  });
}

const BIOME_COLORS = [0x2b5a8a, 0x3f86b0, 0x4f9ac0, 0xe0cf94, 0x6aa84a, 0x3b7a3a, 0x2a8a52, 0xb8a850, 0xd8b868, 0x9aa860, 0x4a7a6a, 0x9ab0b0, 0xe8f0f4, 0x8a8a90, 0x4a6a4a, 0x4a3a34];
export function biomeColor(b: number): number {
  return BIOME_COLORS[b] ?? 0x555555;
}
export function tileIconUrl(biome: number): string {
  return cached(`ti|${biome}`, () => {
    const g = new Grid(32, 32);
    const c = biomeColor(biome);
    const r = mulberry32(biome * 77 + 1);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) g.px(x, y, shade(c, (r() - 0.5) * 0.18 + (y > 20 ? -0.1 : 0)));
    g.outline(INK);
    return g.toUrl();
  });
}

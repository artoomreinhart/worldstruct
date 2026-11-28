// Procedural heraldry: dynasty coats of arms (24x28), realm banners (20x28) and small shield icons.

import { cached, Grid, lum, mix, mulberry32, shade } from './grid';

const METALS = [0xe8c84a, 0xefece0];
const COLOURS = [0xb8322a, 0x2c58b4, 0x2e8a40, 0x232326, 0x7a3a9a, 0xc4702a, 0x1f8a9a];
const INK = 0x14100e;

export interface ChargeDef {
  name: string;
  rows: string[];
}

// 11 wide glyphs. '#' = charge colour, 'o' = eye / detail (field-dark).
export const CHARGES: ChargeDef[] = [
  { name: 'star', rows: ['.....#.....', '.....#.....', '....###....', '....###....', '###########', '.#########.', '..#######..', '...#####...', '..###.###..', '..##...##..', '.##.....##.'] },
  { name: 'sun', rows: ['.....#.....', '..#..#..#..', '...#####...', '.#.#####.#.', '..#######..', '##.#####.##', '..#######..', '.#.#####.#.', '...#####...', '..#..#..#..', '.....#.....'] },
  { name: 'crescent', rows: ['...#####...', '..###.###..', '.###.......', '.##........', '###........', '###........', '###........', '.##........', '.###.......', '..###.###..', '...#####...'] },
  { name: 'sword', rows: ['.....#.....', '....###....', '....###....', '....###....', '....###....', '....###....', '....###....', '.#########.', '.....#.....', '.....#.....', '....###....'] },
  { name: 'tower', rows: ['#.#.#.#.#.#', '###########', '.#########.', '.###ooo###.', '.###ooo###.', '.#########.', '.#########.', '.####.####.', '.###...###.', '.###...###.', '###########'] },
  { name: 'tree', rows: ['...#####...', '..#######..', '.#########.', '###########', '.#########.', '..#######..', '.#########.', '...#####...', '.....#.....', '.....#.....', '....###....'] },
  { name: 'fish', rows: ['...........', '..####...#.', '.########.##', '##o#######.#', '.########.##', '..####...#.', '...........', '...........', '...........', '...........', '...........'].map((r) => r.slice(0, 11)) },
  { name: 'key', rows: ['...#####...', '..##...##..', '..#.....#..', '..##...##..', '...#####...', '.....#.....', '.....#.....', '.....###...', '.....#.....', '.....###...', '.....#.....'] },
  { name: 'antlers', rows: ['#.#.....#.#', '#.#.....#.#', '##.#...#.##', '.###...###.', '..###.###..', '...#####...', '...#o#o#...', '....###....', '....###....', '.....#.....', '...........'] },
  { name: 'fleur', rows: ['.....#.....', '....###....', '...#####...', '...#####...', '.##.###.##.', '###.###.###', '###.###.###', '.#########.', '..#######..', '.....#.....', '....###....'] },
  { name: 'crown', rows: ['...........', '#....#....#', '##..###..##', '###.###.###', '###########', '###########', '.#########.', '.#o##o##o#.', '.#########.', '...........', '...........'] },
  { name: 'wave', rows: ['..##...##..', '.#..#.#..#.', '#....#....#', '...........', '..##...##..', '.#..#.#..#.', '#....#....#', '...........', '...........', '...........', '...........'] },
  { name: 'cross', rows: ['....###....', '....###....', '....###....', '###########', '###########', '###########', '....###....', '....###....', '....###....', '....###....', '...........'] },
  { name: 'spear', rows: ['.....#.....', '....###....', '...#####...', '.....#.....', '.....#.....', '.....#.....', '.....#.....', '.....#.....', '.....#.....', '.....#.....', '.....#.....'] },
  { name: 'chalice', rows: ['.#########.', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....', '.....#.....', '....###....', '..#######..', '...........', '...........'] },
  { name: 'anchor', rows: ['....###....', '....#.#....', '....###....', '.....#.....', '..#######..', '.....#.....', '.....#.....', '#....#....#', '##...#...##', '.####.####.', '..#######..'] },
];

export function drawCharge(g: Grid, idx: number, x: number, y: number, c: number, c2: number, outline = true): void {
  const def = CHARGES[((idx % CHARGES.length) + CHARGES.length) % CHARGES.length];
  const tmp = new Grid(13, 13);
  tmp.stamp(def.rows, 1, 1, c, c2);
  if (outline) tmp.outline(INK);
  g.blit(tmp, x - 1, y - 1);
}

interface Look {
  field: number;
  second: number;
  charge: number;
  div: number;
  chargeIdx: number;
  chargeAlt: number;
  border: boolean;
}

function look(seed: number): Look {
  const r = mulberry32(seed * 31 + 5);
  const metalFirst = r() < 0.4;
  const metal = METALS[Math.floor(r() * METALS.length)];
  const col = COLOURS[Math.floor(r() * COLOURS.length)];
  let col2 = COLOURS[Math.floor(r() * COLOURS.length)];
  if (col2 === col) col2 = COLOURS[(COLOURS.indexOf(col) + 2) % COLOURS.length];
  const field = metalFirst ? metal : col;
  const second = metalFirst ? col : r() < 0.7 ? metal : col2;
  const div = Math.floor(r() * 10);
  // charge contrasts with the field centre: metal on colour, colour on metal
  const centre = div === 3 || div === 5 ? field : div === 1 ? field : div === 2 ? second : div === 4 ? second : field;
  const metalCentre = METALS.includes(centre);
  const charge = metalCentre ? (col === centre ? col2 : col) : metal;
  return {
    field,
    second,
    charge: charge === centre ? 0xefece0 : charge,
    div,
    chargeIdx: Math.floor(r() * CHARGES.length),
    chargeAlt: Math.floor(r() * CHARGES.length),
    border: r() < 0.25,
  };
}

const SW = 24;
const SH = 28;
function shieldHalfWidth(y: number, h: number, w: number): number {
  const straight = h * 0.5;
  if (y < straight) return w / 2;
  const t = (y - straight) / (h - straight);
  return (w / 2) * Math.sqrt(Math.max(0, 1 - Math.pow(t, 1.7)));
}

function drawShield(L: Look, w: number, h: number, withCharge: boolean): Grid {
  const g = new Grid(w, h);
  const cx = w / 2;
  for (let y = 0; y < h; y++) {
    const hw = shieldHalfWidth(y + 0.5, h, w);
    for (let x = 0; x < w; x++) {
      if (Math.abs(x + 0.5 - cx) > hw) continue;
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h;
      let second = false;
      switch (L.div) {
        case 1: second = u > 0.5; break; // per pale
        case 2: second = v > 0.45; break; // per fess
        case 3: second = (u > 0.5) !== (v > 0.42); break; // quarterly
        case 4: second = v > 0.52 - Math.abs(u - 0.5) * 0.9 && v < 1.1; break; // chevron
        case 5: second = u - 0.5 > (v - 0.5) * 0.9 - 0.12 && u - 0.5 < (v - 0.5) * 0.9 + 0.12 ? true : false; break; // bend (band)
        case 6: second = Math.abs(u - 0.5) < 0.12 || Math.abs(v - 0.4) < 0.1; break; // cross
        case 7: second = Math.abs(Math.abs(u - 0.5) - Math.abs(v - 0.42) * 0.75) < 0.09; break; // saltire
        case 8: second = v < 0.28; break; // chief
        case 9: second = Math.floor(u * 5) % 2 === 1; break; // pallets
        default: second = false;
      }
      g.px(x, y, second ? L.second : L.field);
    }
  }
  if (L.border) {
    const copy = g.maskOf(0);
    g.map((c, x, y) => {
      const edge = copy.get(x - 2, y) === -1 || copy.get(x + 2, y) === -1 || copy.get(x, y - 2) === -1 || copy.get(x, y + 2) === -1;
      return edge ? (c === L.second ? L.field : L.second) : c;
    });
  }
  if (withCharge) {
    const cxp = Math.round(cx - 5.5);
    const cyp = L.div === 8 ? 10 : L.div === 2 || L.div === 4 ? 9 : 8;
    if (L.div === 6 || L.div === 3) {
      // quartered / crossed fields: a small charge in the centre and an echo
      drawCharge(g, L.chargeIdx, cxp, cyp, L.charge, INK);
    } else drawCharge(g, L.chargeIdx, cxp, cyp, L.charge, shade(L.field, -0.4));
  }
  // bevel + outline
  g.map((c, x, y) => (g.get(x - 1, y) === -1 || g.get(x, y - 1) === -1 ? shade(c, 0.12) : g.get(x + 1, y) === -1 || g.get(x, y + 1) === -1 ? shade(c, -0.15) : c));
  g.outline(INK);
  return g;
}

/** 26x30 coat of arms (24x28 + outline). */
export function shieldUrl(seed: number): string {
  return cached(`sh|${seed}`, () => {
    const g = new Grid(SW + 2, SH + 2);
    g.blit(drawShield(look(seed), SW, SH, true), 1, 1);
    return g.toUrl();
  });
}
export const SHIELD_SIZE = { w: SW + 2, h: SH + 2 };

/** Tiny 12x14 shield icon for lists. */
export function shieldIconUrl(seed: number): string {
  return cached(`shi|${seed}`, () => {
    const L = look(seed);
    const g = new Grid(14, 16);
    const s = drawShield({ ...L, border: false }, 12, 14, false);
    g.blit(s, 1, 1);
    // a 3x3 charge hint in the middle
    const cx = 5;
    const cy = 4;
    g.rect(cx, cy, 3, 3, L.charge);
    g.px(cx + 1, cy + 3, L.charge);
    g.outline(INK);
    // redo the outline-less interior (outline just added around everything)
    return g.toUrl();
  });
}

/** Realm banner: swallow-tailed flag in the realm colour with the ruling dynasty's charge. */
export function bannerUrl(color: number, heraldrySeed: number, rank = 2): string {
  return cached(`bn|${color}|${heraldrySeed}|${rank}`, () => {
    const L = look(heraldrySeed);
    const W = 22;
    const H = 30;
    const g = new Grid(W, H);
    const base = lum(color) < 0.22 ? shade(color, 0.25) : color;
    const dark = shade(base, -0.28);
    const light = shade(base, 0.2);
    for (let y = 3; y < H - 1; y++) {
      // swallowtail cut
      const cut = y > H - 8 ? Math.min(7, (y - (H - 8)) * 1.2) : 0;
      for (let x = 2; x < W - 1; x++) {
        const mid = (W + 1) / 2;
        if (cut > 0 && Math.abs(x - mid) < cut * 0.9 && y > H - 8) continue;
        g.px(x, y, x > W - 7 ? dark : x < 5 ? light : base);
      }
    }
    // trim border
    const trim = lum(base) > 0.5 ? shade(base, -0.45) : 0xe8c170;
    const copy = g.maskOf(0);
    g.map((c, x, y) => (copy.get(x - 1, y) === -1 || copy.get(x + 1, y) === -1 || copy.get(x, y - 1) === -1 ? trim : c));
    // charge
    const chargeC = lum(base) > 0.5 ? 0x1c1612 : 0xf2ecd8;
    drawCharge(g, L.chargeIdx, 6, 8, chargeC, base, false);
    // rank stripes
    for (let i = 0; i < Math.min(rank, 4); i++) g.hline(5 + i * 2, 6 + i * 2, 22, trim);
    // pole
    g.rect(0, 0, 2, H, 0x6b4a2a);
    g.vline(1, 0, H - 1, 0x4a321a);
    g.rect(0, 0, 2, 2, 0xe8c170);
    g.outline(INK);
    return g.toUrl();
  });
}

/** 12x15 banner icon. */
export function bannerIconUrl(color: number, seed: number): string {
  return cached(`bni|${color}|${seed}`, () => {
    const L = look(seed);
    const g = new Grid(14, 16);
    const base = lum(color) < 0.22 ? shade(color, 0.25) : color;
    for (let y = 1; y < 13; y++) for (let x = 3; x < 12; x++) if (!(y > 10 && Math.abs(x - 7.5) < (y - 10) * 1.2)) g.px(x, y, x > 8 ? shade(base, -0.25) : base);
    g.rect(1, 0, 1, 15, 0x6b4a2a);
    g.rect(6, 4, 3, 3, lum(base) > 0.5 ? 0x1c1612 : 0xf2ecd8);
    void L;
    g.outline(INK);
    return g.toUrl();
  });
}

export function mixTone(a: number, b: number): number {
  return mix(a, b, 0.5);
}

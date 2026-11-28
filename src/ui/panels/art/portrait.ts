// Procedural 32x32 character portraits, deterministic from portraitSeed (+ age/role/traits/realm colour).

import { cached, desat, Grid, lum, mix, mulberry32, shade } from './grid';

export interface PortraitOpts {
  seed: number;
  sex: 'm' | 'f';
  age: number;
  skin: number; // 0..1
  hair: number; // 0..5
  color: number; // realm colour (clothing)
  role: string;
  rank: number; // realm rank for rulers 0..4
  traits: string[];
  dead: boolean;
  faith?: number; // faith colour (priest stole)
}

const SKIN = [0xf6d9c0, 0xeac29e, 0xd4a077, 0xb57a50, 0x8a5636, 0x5e3a26];
const HAIR = [0x17120f, 0x3a2414, 0x68421f, 0x9a4a22, 0xc8a24a, 0xb8b090];
const GOLD = 0xe8c170;
const GOLD_D = 0xa8742f;
const STEEL = 0x9aa5b4;
const SCAR = 0xb04a4a;

function skinColor(t: number, rnd: () => number): number {
  const x = Math.max(0, Math.min(0.999, t)) * (SKIN.length - 1);
  const i = Math.floor(x);
  return shade(mix(SKIN[i], SKIN[i + 1], x - i), (rnd() - 0.5) * 0.06);
}

function normCloth(c: number): number {
  const l = lum(c);
  if (l < 0.28) return shade(c, (0.28 - l) * 1.6);
  if (l > 0.62) return shade(c, -(l - 0.62) * 1.2);
  return c;
}

const KIND = new Set(['compassionate', 'generous', 'gregarious', 'content', 'just', 'humble', 'forgiving', 'calm', 'saintly', 'peacemaker']);
const CRUEL = new Set(['sadistic', 'callous', 'wrathful', 'vengeful', 'arbitrary', 'arrogant', 'kinslayer', 'paranoid', 'deceitful']);

export function portraitUrl(o: PortraitOpts): string {
  const key = `p|${o.seed}|${o.sex}|${o.age}|${o.skin.toFixed(2)}|${o.hair}|${o.color}|${o.role}|${o.rank}|${o.traits.join(',')}|${o.dead ? 1 : 0}|${o.faith ?? 0}`;
  return cached(key, () => drawPortrait(o).toUrl());
}

export function drawPortrait(o: PortraitOpts): Grid {
  const rnd = mulberry32(o.seed * 7 + 13);
  const tr = new Set(o.traits);
  const child = o.age < 16;
  const elder = o.age >= 60;
  const old = o.age >= 48;
  const male = o.sex === 'm';
  const W = 32;

  // ---- decisions (fixed order for determinism) ----
  const hairStyleR = rnd();
  const fringeR = rnd();
  const beardR = rnd();
  const beardKind = rnd();
  const baldR = rnd();
  const eyeHue = rnd();
  const lashR = rnd();
  const noseR = rnd();

  let skin = skinColor(o.skin, rnd);
  if (tr.has('ill')) skin = mix(skin, 0x9bb07a, 0.28);
  const skinS = shade(skin, -0.16);
  const skinD = shade(skin, -0.34);
  const skinL = shade(skin, 0.1);
  const outlineC = 0x1a1210;

  let hairC = HAIR[Math.max(0, Math.min(5, Math.round(o.hair)))];
  hairC = shade(hairC, (rnd() - 0.5) * 0.12);
  const greyT = Math.max(0, Math.min(1, (o.age - 42) / 28));
  if (greyT > 0) hairC = mix(hairC, o.age > 66 ? 0xe4e2dc : 0xaaa8a2, greyT);
  const hairS = shade(hairC, -0.28);
  const hairL = shade(hairC, 0.16);

  const eyes = [0x3a5ea8, 0x4a7a3a, 0x6a4020, 0x2a2a30, 0x7a8a96][Math.floor(eyeHue * 5)];
  const cloth = normCloth(o.color || 0x5b6478);
  const clothL = shade(cloth, 0.15);
  const clothD = shade(cloth, -0.22);

  // ---- geometry ----
  const cx = 16;
  const cy = child ? 16.2 : 14;
  const rx = child ? 5.7 : male ? 5.8 : 5.3;
  const ry = child ? 5.6 : 6.6;
  const inHead = (x: number, y: number, ex = 0): boolean => {
    const dx = (x + 0.5 - cx) / (rx + ex);
    const dy = (y + 0.5 - cy) / (ry + ex);
    return dx * dx + dy * dy <= 1;
  };
  const top = Math.round(cy - ry);
  const eyeY = child ? 16 : 13;
  const sy = child ? 26 : 24; // shoulder top

  const fig = new Grid(W, W); // body + head + face
  const back = new Grid(W, W); // behind everything (hood, long hair, halo back)
  const hairL1 = new Grid(W, W); // front hair
  const hg = new Grid(W, W); // headgear
  const ov = new Grid(W, W); // overlays (scars, halo front)

  // ---- hair style ----
  type HStyle = 'short' | 'long' | 'bun' | 'bald' | 'wild' | 'braid' | 'crop';
  let hs: HStyle;
  if (tr.has('mad')) hs = 'wild';
  else if (child) hs = male ? 'crop' : hairStyleR < 0.5 ? 'braid' : 'short';
  else if (male) hs = baldR < 0.16 + (elder ? 0.32 : old ? 0.14 : 0) ? 'bald' : hairStyleR < 0.45 ? 'short' : hairStyleR < 0.78 ? 'long' : 'crop';
  else hs = hairStyleR < 0.4 ? 'long' : hairStyleR < 0.7 ? 'bun' : hairStyleR < 0.88 ? 'braid' : 'short';

  const hood = o.role === 'prophet';
  const helmet = o.role === 'commander';

  if (hs === 'long' || hs === 'braid' || hs === 'wild') {
    const len = hs === 'long' ? 27 : hs === 'wild' ? 19 : 23;
    for (let y = top; y <= len; y++)
      for (let x = 8; x <= 23; x++) {
        const wide = rx + 2.3 + (hs === 'wild' ? 1.6 : 0);
        if (y <= cy) {
          if (!inHead(x, y, wide - rx + 0.2)) continue;
        } else if (Math.abs(x + 0.5 - cx) > wide - (y > cy + 8 ? 0.8 : 0)) continue;
        if (y > cy + 3 && Math.abs(x + 0.5 - cx) < rx - 0.2 && hs !== 'long') continue;
        if (hs === 'braid' && y > cy + 2 && x < 16) continue;
        back.px(x, y, hairC);
      }
  }
  if (hs === 'bun') back.disc(cx, top - 0.5, 2.6, 2.2, hairC);

  const hoodC = mix(0x4a3a6a, cloth, 0.3);
  if (hood) {
    back.disc(cx, cy - 0.5, rx + 3.4, ry + 3, hoodC);
    for (let y = sy; y < sy + 3; y++) back.hline(cx - 9, cx + 8, y, hoodC);
  }

  // ---- body ----
  const hwTop = child ? 5.5 : male ? 7.5 : 6.2;
  const slope = child ? 1.15 : male ? 1.25 : 1.05;
  for (let y = sy; y < W; y++) {
    const hw = hwTop + (y - sy) * slope + (y === sy ? -1 : 0);
    for (let x = Math.floor(cx - hw); x < Math.ceil(cx + hw); x++) {
      if (Math.abs(x + 0.5 - cx) > hw) continue;
      let c = cloth;
      if (x >= cx + 3) c = clothD;
      else if (x < cx - 5 && y > sy + 1) c = clothL;
      fig.px(x, y, c);
    }
  }
  const trimC = o.role === 'ruler' || o.role === 'heir' || o.role === 'consort' ? GOLD : shade(cloth, 0.28);
  const recolor = (base: number): void => {
    for (let y = sy; y < W; y++)
      for (let x = 0; x < W; x++) if (fig.get(x, y) !== -1) fig.px(x, y, x >= cx + 3 ? shade(base, -0.22) : x < cx - 5 ? shade(base, 0.06) : base);
  };
  if (o.role === 'priest' || o.role === 'prophet') {
    recolor(o.role === 'priest' ? 0xe6dcc0 : 0xc9b890);
    const stole = normCloth(o.faith ?? o.color);
    for (let y = sy + 1; y < W; y++) {
      fig.px(cx - 3, y, stole);
      fig.px(cx - 2, y, stole);
      fig.px(cx + 1, y, stole);
      fig.px(cx + 2, y, shade(stole, -0.2));
    }
  } else if (o.role === 'commander') {
    for (const side of [-1, 1])
      for (let y = sy; y < sy + 4; y++)
        for (let k = 0; k < 6 - (y - sy) * 0.6; k++) {
          const x = side < 0 ? cx - 5 - k : cx + 4 + k;
          fig.px(x, y, side < 0 ? STEEL : shade(STEEL, -0.25));
        }
    fig.hline(cx - 5, cx + 4, sy, shade(STEEL, -0.1));
    for (let y = sy + 4; y < W; y++) fig.hline(cx - 2, cx + 1, y, shade(cloth, 0.1));
  } else if (o.role === 'wanderer') {
    recolor(0x6b5238);
    fig.px(cx - 4, sy + 4, 0x8a6a48);
    fig.px(cx + 3, sy + 6, 0x8a6a48);
  } else if (o.role === 'councillor') {
    for (let k = 0; k < 9; k++) fig.px(cx - 4 + k, sy + 2 + Math.round(2.4 * Math.sin((k / 8) * Math.PI)), GOLD);
  }
  if (o.role === 'ruler' && o.rank >= 3) {
    for (let y = sy; y < sy + 3; y++)
      for (let x = Math.floor(cx - 10); x < cx + 10; x++) {
        if (fig.get(x, y) === -1) continue;
        fig.px(x, y, (x + y) % 4 === 0 ? 0x30262a : 0xf1ece0);
      }
  }
  // neck
  for (let y = sy - 4; y <= sy + 1; y++) for (let x = 14; x <= 17; x++) fig.px(x, y, x >= 16 ? skinS : skin);
  // neckline V
  for (let i = 0; i < 4; i++) {
    const hw = 3 - i;
    for (let x = cx - hw; x < cx + hw; x++) fig.px(x, sy + i, x >= cx ? skinS : skin);
    if (o.role !== 'priest' && o.role !== 'prophet') {
      fig.px(cx - hw - 1, sy + i, trimC);
      fig.px(cx + hw, sy + i, shade(trimC, -0.15));
    }
  }
  if (o.role === 'ruler' || o.role === 'heir') {
    fig.px(cx - 1, sy + 4, 0xe86a6a);
    fig.px(cx, sy + 4, 0xd04848);
    fig.px(cx - 1, sy + 5, 0xa83030);
    fig.px(cx, sy + 5, 0xa83030);
  }

  // ---- head ----
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      if (!inHead(x, y)) continue;
      let c = skin;
      if (x >= cx + rx - 2.2) c = skinS;
      else if (x < cx - rx + 1.2) c = skinL;
      if (y >= cy + ry - 2.2 && x > cx - 4 && x < cx + 4) c = mix(c, skinS, 0.4);
      fig.px(x, y, c);
    }
  const earY = Math.round(cy + 1);
  for (const [ex, c] of [
    [Math.floor(cx - rx) - 1, skinS],
    [Math.ceil(cx + rx), skinD],
  ] as const) {
    fig.px(ex, earY, c);
    fig.px(ex, earY + 1, c);
  }

  // ---- face ----
  const crazy = tr.has('mad');
  const cursed = tr.has('cursed');
  const patch = tr.has('maimed');
  const eyeC = cursed ? 0xe03a3a : eyes;
  const drawEye = (x0: number, outer: -1 | 1, big: boolean): void => {
    const h = big || child ? 2 : 1;
    for (let j = 0; j < h; j++) {
      fig.px(x0, eyeY + j, eyeC);
      fig.px(x0 + outer, eyeY + j, cursed ? 0x602020 : 0xeee8d8);
    }
    fig.px(x0 + outer, eyeY - 1, shade(skin, -0.1));
  };
  drawEye(13, -1, crazy);
  if (!patch) drawEye(18, 1, false);
  if (crazy) fig.px(18, eyeY, 0x7a2a8a);
  if (!male && !child && lashR < 0.8) {
    fig.px(12, eyeY - 1, skinD);
    fig.px(19, eyeY - 1, skinD);
  }
  if (tr.has('ill')) {
    fig.px(13, eyeY + 1, skinD);
    fig.px(18, eyeY + 1, skinD);
  }
  const browC = child ? shade(hairC, 0.1) : hairS;
  const mood = [...tr].some((t) => CRUEL.has(t)) ? 'stern' : [...tr].some((t) => KIND.has(t)) ? 'kind' : 'flat';
  const by = eyeY - (child ? 3 : 2);
  const brow = (xs: number[], ys: number[]): void => xs.forEach((x, i) => fig.px(x, by + ys[i], browC));
  if (mood === 'stern') {
    brow([12, 13, 14], [-1, 0, 0]);
    brow([17, 18, 19], [0, 0, -1]);
  } else if (mood === 'kind') {
    brow([12, 13, 14], [0, -1, -1]);
    brow([17, 18, 19], [-1, -1, 0]);
  } else {
    brow([12, 13, 14], [0, 0, 0]);
    brow([17, 18, 19], [0, 0, 0]);
  }
  if (patch) {
    fig.rect(18, eyeY - 1, 3, 3, 0x14110f);
    fig.line(10, top + 4, 21, top + 3, 0x14110f);
  }
  const ny = Math.round(cy + 1.8);
  fig.px(16, ny - 1, skinS);
  fig.px(16, ny, skinS);
  fig.px(noseR < 0.5 ? 15 : 16, ny + 1, skinD);
  if (tr.has('drunkard')) {
    fig.px(15, ny + 1, 0xd0605a);
    fig.px(16, ny + 1, 0xc0504a);
    fig.px(12, ny, 0xd8847a);
    fig.px(19, ny, 0xd8847a);
  }
  if (!male || child) {
    const bl = mix(skin, 0xe07a7a, 0.3);
    fig.px(12, ny + 1, bl);
    fig.px(19, ny + 1, bl);
  }
  const my = Math.round(cy + (child ? 3.6 : 4.6));
  const mouthC = mix(skin, 0x7a2a2a, 0.55);
  const lipC = male ? mouthC : mix(skin, 0xc04a58, 0.6);
  const mouth = (): void => {
    if (crazy) {
      [13, 15, 17].forEach((x) => fig.px(x, my, mouthC));
      [14, 16, 18].forEach((x) => fig.px(x, my + 1, mouthC));
    } else if (mood === 'kind') {
      fig.hline(14, 17, my, lipC);
      fig.px(13, my - 1, mouthC);
      fig.px(18, my - 1, mouthC);
    } else if (mood === 'stern') {
      fig.hline(14, 17, my, mouthC);
      fig.px(13, my + 1, mouthC);
      fig.px(18, my + 1, mouthC);
    } else fig.hline(14, 17, my, lipC);
  };
  if (old && !child) {
    const w1 = shade(skin, -0.14);
    fig.hline(14, 17, top + 3, w1);
    if (o.age >= 58) fig.hline(13, 18, top + 4, shade(skin, -0.1));
    fig.px(11, eyeY, w1);
    fig.px(20, eyeY, w1);
    fig.px(12, eyeY + 3, w1);
    fig.px(19, eyeY + 3, w1);
    if (elder) {
      fig.px(12, eyeY + 4, w1);
      fig.px(19, eyeY + 4, w1);
      fig.px(11, eyeY + 1, w1);
      fig.px(20, eyeY + 1, w1);
    }
  }

  // ---- beard ----
  const wantsBeard = male && !child && (o.role === 'priest' || o.role === 'prophet' ? beardR < 0.7 : beardR < (old ? 0.7 : 0.5));
  if (wantsBeard) {
    const kind =
      elder || o.role === 'prophet' ? (beardKind < 0.7 ? 'long' : 'full') : beardKind < 0.4 ? 'full' : beardKind < 0.65 ? 'goatee' : beardKind < 0.85 ? 'stache' : 'long';
    const bc = hairC;
    const bS = hairS;
    if (kind === 'full' || kind === 'long') {
      const y0 = Math.round(cy + 2);
      for (let y = y0; y <= Math.round(cy + ry) + 1; y++)
        for (let x = 9; x <= 22; x++) {
          if (!inHead(x, y, 0.2)) continue;
          if (y === y0 && Math.abs(x + 0.5 - cx) < rx - 1.8) continue;
          fig.px(x, y, x >= cx + 2 ? bS : bc);
        }
      if (kind === 'long')
        for (let y = Math.round(cy + ry) + 1; y <= Math.round(cy + ry) + 5; y++) {
          const hw = Math.max(1.2, 4.6 - (y - Math.round(cy + ry)) * 0.8);
          for (let x = Math.floor(cx - hw); x < Math.ceil(cx + hw); x++) fig.px(x, y, x >= cx + 1 ? bS : bc);
        }
    } else if (kind === 'goatee') {
      for (let y = my + 1; y <= my + 3; y++) for (let x = 14; x <= 17; x++) fig.px(x, y, x >= 16 ? bS : bc);
      fig.hline(13, 18, my - 1, bc);
    } else {
      fig.hline(12, 19, my - 1, bc);
      fig.hline(13, 18, my - 2, bS);
      fig.px(12, my, bc);
      fig.px(19, my, bc);
    }
  } else if (male && !child && o.age >= 20) {
    for (let y = Math.round(cy + 3); y < Math.round(cy + ry); y++)
      for (let x = 11; x <= 20; x++) if (inHead(x, y) && (x + y) % 2 === 0) fig.px(x, y, mix(skin, hairC, 0.28));
  }
  mouth();

  // ---- front hair ----
  if (hs !== 'bald') {
    const lineY = top + 3;
    for (let y = top - 2; y <= lineY + 2; y++)
      for (let x = 8; x <= 24; x++) {
        const ex = hs === 'wild' ? 1.4 : hs === 'crop' ? 0.5 : 0.9;
        if (!inHead(x, y, ex)) continue;
        let lim = lineY;
        if (fringeR < 0.33) lim = lineY + (x < cx - 1 ? 1 : x > cx + 2 ? -1 : 0);
        else if (fringeR < 0.66) lim = lineY + (Math.abs(x + 0.5 - cx) < 2 ? -1 : 0);
        if (y <= lim) hairL1.px(x, y, hairC);
        const side = Math.abs(x + 0.5 - cx) > rx - 1.1;
        if (side && y <= Math.round(cy) + (hs === 'crop' || hs === 'short' ? 0 : 1)) hairL1.px(x, y, hairC);
      }
    if (hs === 'wild')
      for (let i = 0; i < 22; i++) {
        const a = Math.PI * (1.0 + rnd() * 1.0);
        hairL1.px(cx + Math.cos(a) * (rx + 1.5 + rnd() * 2.2), cy + Math.sin(a) * (ry + 1 + rnd() * 2.6), i % 3 ? hairC : hairS);
      }
    if (hs === 'bun') hairL1.disc(cx, top - 0.5, 2.6, 2.2, hairC);
  } else {
    for (let y = Math.round(cy - 1); y <= Math.round(cy + 1); y++) for (const x of [10, 11, 20, 21]) hairL1.px(x, y, hairC);
  }
  const shadeHair = (g: Grid): void => {
    const copy = g.maskOf(0);
    g.map((c, x, y) => {
      if (c !== hairC) return c;
      if (copy.get(x, y - 1) === -1) return hairL;
      if (x >= cx + 3) return hairS;
      if ((x * 7 + y * 13) % 11 === 0) return hairL;
      return c;
    });
  };
  shadeHair(hairL1);
  shadeHair(back);
  if (hs === 'braid') {
    // a plait over the left shoulder
    for (let y = 18; y <= 29; y++) {
      const x = 10 + (y % 2);
      hairL1.px(x, y, y % 3 ? hairC : hairS);
      hairL1.px(x + 1, y, y % 3 ? hairS : hairC);
    }
  }

  // ---- headgear ----
  const band = (y: number, c: number, c2: number): void => {
    for (let x = 10; x <= 21; x++) if (inHead(x, y, 0.7)) hg.px(x, y, x >= cx + 3 ? c2 : c);
  };
  if (o.role === 'ruler') {
    const r = Math.max(0, Math.min(4, o.rank));
    if (r === 0) {
      band(top + 2, 0xb8602a, 0x8a4018);
      hg.px(19, top + 2, 0xe8d8a0);
      for (let k = 0; k < 6; k++) hg.px(20 + (k > 2 ? 1 : 0), top + 1 - k, k % 2 ? 0xe9e2d0 : 0xc84a3a);
    } else if (r === 1) {
      band(top + 1, GOLD, GOLD_D);
      band(top + 2, GOLD_D, shade(GOLD_D, -0.2));
      hg.px(16, top + 1, 0x4aa8e8);
    } else if (r === 2) {
      band(top + 1, GOLD, GOLD_D);
      band(top + 2, GOLD_D, shade(GOLD_D, -0.2));
      for (const x of [11, 16, 20]) {
        hg.px(x, top, GOLD);
        hg.px(x, top - 1, GOLD);
        hg.px(x, top - 2, 0xf4e6a8);
      }
      hg.px(16, top + 1, 0xd04848);
    } else if (r === 3) {
      band(top, GOLD, GOLD_D);
      band(top + 1, GOLD, GOLD_D);
      band(top + 2, GOLD_D, shade(GOLD_D, -0.2));
      for (const [x, h] of [[11, 3], [13, 4], [16, 5], [19, 4], [21, 3]] as const) for (let k = 1; k <= h; k++) hg.px(x, top - k, k === h ? 0xf4e6a8 : GOLD);
      for (let x = 12; x <= 20; x++) hg.px(x, top - 1, x % 2 ? 0xb03030 : 0x902020);
      hg.px(16, top + 1, 0xd04848);
      hg.px(13, top + 1, 0x4aa8e8);
      hg.px(19, top + 1, 0x4aa8e8);
    } else {
      band(top, GOLD, GOLD_D);
      band(top + 1, GOLD, GOLD_D);
      band(top + 2, GOLD_D, shade(GOLD_D, -0.2));
      for (const x of [10, 12, 20, 21]) {
        hg.px(x, top - 1, GOLD);
        hg.px(x, top - 2, 0xf4e6a8);
      }
      for (let x = 12; x <= 19; x++) hg.px(x, top - 1, 0xb03030);
      for (let k = 0; k < 6; k++) {
        hg.px(11 + k * 0.9, top - 2 - k, GOLD);
        hg.px(20 - k * 0.9, top - 2 - k, GOLD_D);
      }
      hg.hline(14, 17, top - 8, GOLD);
      hg.px(15, top - 9, 0xe86a6a);
      hg.px(16, top - 9, 0xd04848);
      hg.px(16, top + 1, 0x4aa8e8);
      hg.px(13, top + 1, 0xd04848);
      hg.px(19, top + 1, 0xd04848);
    }
  } else if (o.role === 'consort' || o.role === 'heir') {
    const cons = o.role === 'consort';
    band(top + 3, cons ? 0xe4e8f0 : GOLD, cons ? 0xa4a8b8 : GOLD_D);
    hg.px(16, top + 2, cons ? 0x6ab8e8 : 0xd04848);
    hg.px(16, top + 3, cons ? 0x4a98c8 : 0xa83030);
  } else if (o.role === 'priest') {
    const wh = 0xf0e8d0;
    for (let y = 0; y <= top + 2; y++) {
      const hw = Math.max(0.5, (y / (top + 2)) * 5.4 + 0.4);
      for (let x = Math.floor(cx - hw); x < Math.ceil(cx + hw); x++) hg.px(x, y, x >= cx + 1 ? shade(wh, -0.2) : wh);
    }
    for (let y = 1; y <= top + 2; y++) hg.px(16, y, GOLD);
    band(top + 2, GOLD, GOLD_D);
    hg.px(15, 3, GOLD);
    hg.px(17, 3, GOLD);
  } else if (helmet) {
    for (let y = top - 2; y <= top + 5; y++)
      for (let x = 9; x <= 23; x++) {
        if (!inHead(x, y, 1.1)) continue;
        const lim = top + 3 + (Math.abs(x + 0.5 - cx) > rx - 0.6 ? 3 : 0);
        if (y <= lim) hg.px(x, y, x >= cx + 3 ? shade(STEEL, -0.3) : x < cx - 3 ? shade(STEEL, 0.15) : STEEL);
      }
    hg.hline(10, 21, top + 3, shade(STEEL, -0.35));
    for (let y = top + 3; y <= top + 8; y++) {
      hg.px(16, y, STEEL);
      hg.px(15, y, shade(STEEL, 0.1));
    }
    const plume = normCloth(o.color || 0xc03030);
    for (let k = 0; k < 4; k++) {
      hg.px(15, top - 3 - k, plume);
      hg.px(16, top - 3 - k, shade(plume, -0.2));
    }
    hg.px(14, top - 3, plume);
  } else if (o.role === 'councillor') {
    const capC = shade(cloth, -0.3);
    for (let y = top - 1; y <= top + 3; y++)
      for (let x = 9; x <= 23; x++) if (inHead(x, y, 1.3) && y <= top + 2 + (x < 12 ? 1 : 0)) hg.px(x, y, x >= cx + 3 ? shade(capC, -0.2) : capC);
    hg.px(19, top - 2, 0xe8e0d0);
    hg.px(20, top - 3, 0xe8e0d0);
    hg.px(21, top - 3, 0xc8c0b0);
  } else if (o.role === 'wanderer') {
    for (let x = 10; x <= 21; x++) if (inHead(x, top + 2, 0.8)) hg.px(x, top + 2, x >= cx + 3 ? 0x7a6a50 : 0xb09a70);
    for (let x = 10; x <= 21; x++) if (inHead(x, top + 3, 0.8) && x % 3) hg.px(x, top + 3, 0x8a7a5a);
  }
  if (hood) {
    for (let y = top - 1; y <= top + 2; y++) for (let x = 9; x <= 23; x++) if (inHead(x, y, 1.0)) hg.px(x, y, hoodC);
    for (let x = 12; x <= 19; x++) hg.px(x, top + 3, shade(hoodC, -0.2));
  }

  // ---- trait overlays ----
  if (tr.has('scarred') || tr.has('wounded')) {
    ov.px(19, eyeY - 2, SCAR);
    ov.px(19, eyeY - 1, SCAR);
    ov.px(19, eyeY, shade(SCAR, 0.2));
    ov.px(20, eyeY + 1, SCAR);
    ov.px(20, eyeY + 2, SCAR);
    ov.px(20, eyeY + 3, SCAR);
    ov.px(18, eyeY + 2, shade(SCAR, 0.3));
    ov.px(21, eyeY + 2, shade(SCAR, 0.3));
  }
  if (tr.has('wounded')) {
    for (let x = 11; x <= 20; x++) if (inHead(x, top + 3, 0.7)) ov.px(x, top + 3, 0xeee8dc);
    ov.px(14, top + 3, 0xc04040);
    ov.px(14, top + 4, 0xa03030);
  }
  const glow = tr.has('blessed') || tr.has('saintly');
  if (glow) {
    const hy = top - 2;
    const hc = tr.has('saintly') ? 0xfff0a8 : 0xe8c170;
    for (let a = 0; a < 48; a++) {
      const t = (a / 48) * Math.PI * 2;
      const x = cx + Math.cos(t) * 7.5;
      const y = hy + Math.sin(t) * 2.2;
      if (Math.sin(t) < 0) ov.px(x, y, hc);
      else back.px(x, y, shade(hc, -0.25));
    }
    if (tr.has('saintly')) {
      ov.px(5, 6, 0xfff0a8);
      ov.px(27, 9, 0xfff0a8);
      ov.px(7, 18, 0xe8c170);
      ov.px(26, 4, 0xe8c170);
    }
  }

  // ---- compose ----
  const final = new Grid(W, W);
  const bgBase = mix(o.color || 0x4a5578, 0x10131c, 0.78);
  const bgL = shade(bgBase, 0.1);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - 16, y + 0.5 - 13);
      let c = y < 20 ? bgBase : shade(bgBase, -0.1);
      if (d < 13 && (d < 11.5 || (x + y) % 2 === 0)) c = bgL;
      if (glow && d < 15 && (d < 12 || (x + y) % 2 === 0)) c = mix(c, 0xe8c870, d < 12 ? 0.22 : 0.12);
      if (cursed && d > 8 && d < 15 && (x * 3 + y * 5) % 7 < 2) c = mix(c, 0x6a2a8a, 0.55);
      final.px(x, y, c);
    }
  for (let i = 0; i < W; i++) {
    final.px(i, 0, shade(bgBase, -0.25));
    final.px(0, i, shade(bgBase, -0.25));
  }
  const sil = new Grid(W, W);
  for (const g of [back, fig, hairL1, hg, ov]) sil.blit(g.maskOf(outlineC), 0, 0);
  sil.outline(outlineC);
  final.blit(sil, 0, 0);
  final.blit(back, 0, 0);
  final.blit(fig, 0, 0);
  final.blit(hairL1, 0, 0);
  final.blit(hg, 0, 0);
  final.blit(ov, 0, 0);

  if (o.dead) {
    final.map((c) => shade(desat(c, 0.9), -0.28));
    const gc = 0xcfcab8;
    final.rect(25, 22, 4, 9, 0x0c0c10);
    final.rect(23, 24, 8, 4, 0x0c0c10);
    final.vline(26, 23, 29, gc);
    final.hline(24, 28, 25, gc);
    final.vline(27, 23, 29, shade(gc, -0.3));
    final.hline(24, 28, 26, shade(gc, -0.3));
  }
  return final;
}

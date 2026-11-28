// Seeded 2D simplex noise + fBm / ridged helpers. Pure, no globals.

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GX = new Float64Array(16);
const GY = new Float64Array(16);
for (let i = 0; i < 16; i++) {
  GX[i] = Math.cos((i * Math.PI) / 8);
  GY[i] = Math.sin((i * Math.PI) / 8);
}

export class Simplex2 {
  private perm = new Uint8Array(512);

  constructor(seed: number) {
    let s = seed >>> 0 || 1;
    const rnd = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }

  /** Roughly -1..1. */
  noise2(xin: number, yin: number): number {
    const perm = this.perm;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      t0 *= t0;
      const g = perm[ii + perm[jj]] & 15;
      n += t0 * t0 * (GX[g] * x0 + GY[g] * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      t1 *= t1;
      const g = perm[ii + i1 + perm[jj + j1]] & 15;
      n += t1 * t1 * (GX[g] * x1 + GY[g] * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      t2 *= t2;
      const g = perm[ii + 1 + perm[jj + 1]] & 15;
      n += t2 * t2 * (GX[g] * x2 + GY[g] * y2);
    }
    const v = 99 * n;
    return v > 1 ? 1 : v < -1 ? -1 : v;
  }
}

/** Fractal Brownian motion, -1..1. */
export function fbm(n: Simplex2, x: number, y: number, octaves: number, lac = 2, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * n.noise2(x * f + o * 31.7, y * f - o * 17.3);
    norm += amp;
    amp *= gain;
    f *= lac;
  }
  return sum / norm;
}

/** fBm remapped to 0..1. */
export function fbm01(n: Simplex2, x: number, y: number, octaves: number, lac = 2, gain = 0.5): number {
  return fbm(n, x, y, octaves, lac, gain) * 0.5 + 0.5;
}

/** Ridged multifractal, 0..1 (1 along sharp crest lines). */
export function ridged(n: Simplex2, x: number, y: number, octaves: number, lac = 2, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let f = 1;
  let norm = 0;
  let w = 1;
  for (let o = 0; o < octaves; o++) {
    let v = 1 - Math.abs(n.noise2(x * f + o * 13.1, y * f - o * 7.7));
    v *= v;
    v *= w;
    w = v * 2 > 1 ? 1 : v * 2;
    sum += v * amp;
    norm += amp;
    amp *= gain;
    f *= lac;
  }
  return sum / norm;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = (x - e0) / (e1 - e0);
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

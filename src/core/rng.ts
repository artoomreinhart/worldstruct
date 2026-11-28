// Seeded sfc32 RNG. State lives in world.rngState so saves replay deterministically.

export class Rng {
  private s: [number, number, number, number];

  constructor(state: [number, number, number, number]) {
    this.s = state;
  }

  static seedState(seed: number): [number, number, number, number] {
    // splitmix-style scramble of the seed into 4 words
    let h = (seed | 0) ^ 0x9e3779b9;
    const next = () => {
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= h >>> 16;
      return h >>> 0;
    };
    const s: [number, number, number, number] = [next(), next(), next(), next()];
    const r = new Rng(s);
    for (let i = 0; i < 12; i++) r.next();
    return s;
  }

  /** Float in [0, 1). */
  next(): number {
    const s = this.s;
    const t = (((s[0] + s[1]) | 0) + s[3]) | 0;
    s[3] = (s[3] + 1) | 0;
    s[0] = s[1] ^ (s[1] >>> 9);
    s[1] = (s[2] + (s[2] << 3)) | 0;
    s[2] = (s[2] << 21) | (s[2] >>> 11);
    s[2] = (s[2] + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  /** Float in [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return Math.floor(min + this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }

  /** Pick with weights (same length as items). Returns undefined if all weights are <= 0. */
  weighted<T>(items: readonly T[], weights: readonly number[]): T | undefined {
    let total = 0;
    for (let i = 0; i < items.length; i++) total += Math.max(0, weights[i]);
    if (total <= 0) return undefined;
    let r = this.next() * total;
    for (let i = 0; i < items.length; i++) {
      r -= Math.max(0, weights[i]);
      if (r < 0) return items[i];
    }
    return items[items.length - 1];
  }

  /** Approximately normal, mean 0 sd 1. */
  gauss(): number {
    let u = 0;
    for (let i = 0; i < 6; i++) u += this.next();
    return (u - 3) * 1.4142;
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  /** Up to n distinct random elements. */
  sample<T>(arr: readonly T[], n: number): T[] {
    return this.shuffle(arr.slice()).slice(0, n);
  }
}

/** Stateless integer hash -> [0,1). Handy for per-tile visual variation without consuming the RNG. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

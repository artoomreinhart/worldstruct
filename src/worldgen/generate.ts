// Terrain generation: shape -> heights -> climate -> rivers/lakes -> biomes -> flora/fertility/resources.

import type { WorldgenOpts } from '../core/api';
import { Biome, MAX_HEIGHT, MOUNTAIN_LEVEL, SEA_LEVEL } from '../core/constants';
import { markAllDirty } from '../core/grid';
import type { Rng } from '../core/rng';
import { hash2 } from '../core/rng';
import type { World } from '../core/types';
import { clamp } from '../core/util';
import { classifyLand, COAST_DEPTH, FERT_RANGE, FLORA_MAX } from './biomes';
import { fbm, fbm01, ridged, Simplex2, smoothstep } from './noise';
import { placeResources } from './resources';

// ---- tuning ----
export const TUNING = {
  mountainAmp: 150, // height of the sharpest crests, in levels
  crestSharpness: 2.7, // higher = narrower ridgelines and pointier summits
  foothillAmp: 13, // broad skirt under each range
  ridgeScale: 52, // tiles per ridge-noise unit (bigger = broader mountains)
  mountainZoneLo: 0.375, // fbm01 range that gates mountain regions (wide = ranges fade in gently)
  mountainZoneHi: 0.605,
  coastalRamp: 6, // levels gained from coast to deep inland
  hillAmp: 6,
  uplandAmp: 6, // broad, gentle swells
  talus: 6.5, // erosion: steepest drop between neighbouring tiles, in levels
  erosionPasses: 24,
  riverQuantile: 0.978, // fraction of land tiles below river threshold
  lakeBudget: 0.02, // max lake share of land
};

interface Blob {
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  cs: number;
  sn: number;
}

function makeBlobs(rng: Rng, W: number, H: number, layout: string, landFrac: number): Blob[] {
  const n = W * H;
  const area = landFrac * n;
  const blobs: Blob[] = [];
  const place = (count: number, mx: number, my: number): [number, number][] => {
    const pts: [number, number][] = [];
    for (let k = 0; k < count; k++) {
      let best: [number, number] = [W / 2, H / 2];
      let bestD = -1;
      for (let t = 0; t < 30; t++) {
        const p: [number, number] = [rng.range(mx, W - mx), rng.range(my, H - my)];
        let d = 1e9;
        for (const q of pts) d = Math.min(d, Math.hypot((p[0] - q[0]) / 1.4, p[1] - q[1]));
        if (pts.length === 0) d = Math.min(p[0], W - p[0], p[1], H - p[1]);
        if (d > bestD) {
          bestD = d;
          best = p;
        }
      }
      pts.push(best);
    }
    return pts;
  };
  const mk = (p: [number, number], r: number, stretch: number): Blob => {
    const ang = rng.range(0, Math.PI);
    return {
      cx: p[0],
      cy: p[1],
      ax: Math.min(r * stretch, W * 0.46),
      ay: Math.min(r * rng.range(0.7, 1.0), H * 0.4),
      cs: Math.cos(ang * 0.5),
      sn: Math.sin(ang * 0.5),
    };
  };
  if (layout === 'pangaea') {
    const r = Math.sqrt(area / Math.PI) * 1.2;
    const c: [number, number] = [W / 2 + rng.range(-0.06, 0.06) * W, H / 2 + rng.range(-0.06, 0.06) * H];
    blobs.push(mk(c, r, 1.35));
    const sats = place(rng.int(2, 3), W * 0.12, H * 0.2);
    for (const s of sats) blobs.push(mk(s, r * 0.28, 1.1));
  } else if (layout === 'archipelago') {
    const k = Math.max(7, Math.round((9 + rng.int(0, 6)) * Math.sqrt(n / 45056)));
    const r = Math.sqrt(area / (k * Math.PI)) * 0.95;
    for (const p of place(k, W * 0.08, H * 0.12)) blobs.push(mk(p, r * rng.range(0.6, 1.3), 1.2));
  } else {
    // (maps beyond the largest preset get proportionally more continents instead of a few vast ones)
    const k = n < 16000 ? rng.int(2, 3) : n < 30000 ? rng.int(3, 4) : n <= 110000 ? rng.int(3, 5) : Math.round(rng.int(3, 5) * Math.sqrt(n / 75000));
    const r = Math.sqrt(area / (k * Math.PI)) * 1.2;
    for (const p of place(k, W * 0.14, H * 0.18)) blobs.push(mk(p, r * rng.range(0.8, 1.2), rng.range(1.0, 1.4)));
  }
  return blobs;
}

/**
 * Thermal erosion: wherever a tile stands more than `talus` levels above a land neighbour, slide some of
 * the excess downhill. Turns sheer columns into continuous slopes without flattening the summits.
 */
function erode(E: Float32Array, land: Uint8Array, W: number, H: number, talus: number, passes: number): void {
  const n = W * H;
  const delta = new Float32Array(n);
  const nb = new Int32Array(8);
  const over = new Float32Array(8);
  for (let pass = 0; pass < passes; pass++) {
    delta.fill(0);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!land[i]) continue;
        let k = 0;
        let total = 0;
        let worst = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const j = i + dy * W + dx;
            if (!land[j]) continue;
            const excess = E[i] - E[j] - (dx && dy ? talus * 1.4142 : talus);
            if (excess <= 0) continue;
            nb[k] = j;
            over[k++] = excess;
            total += excess;
            if (excess > worst) worst = excess;
          }
        }
        if (!k) continue;
        const moved = worst * 0.4;
        delta[i] -= moved;
        for (let m = 0; m < k; m++) delta[nb[m]] += (moved * over[m]) / total;
      }
    }
    for (let i = 0; i < n; i++) E[i] += delta[i];
  }
}

/** Chamfer distance to the nearest source tile (source tiles = 0). */
export function distTransform(src: Uint8Array, W: number, H: number): Float32Array {
  const n = W * H;
  const d = new Float32Array(n);
  const INF = 1e6;
  for (let i = 0; i < n; i++) d[i] = src[i] ? 0 : INF;
  const D = 1.4142;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[i - W] + 1);
        if (x > 0) v = Math.min(v, d[i - W - 1] + D);
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + D);
      }
      d[i] = v;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + 1);
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + D);
        if (x > 0) v = Math.min(v, d[i + W - 1] + D);
      }
      d[i] = v;
    }
  }
  return d;
}

/** 4-connected components of tiles where mask === val. Returns labels (0 = not in mask) and sizes. */
function components(mask: Uint8Array, val: number, W: number, H: number): { label: Int32Array; sizes: number[] } {
  const n = W * H;
  const label = new Int32Array(n);
  const sizes: number[] = [0];
  const q = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (mask[s] !== val || label[s]) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    q[tail++] = s;
    label[s] = id;
    while (head < tail) {
      const c = q[head++];
      const x = c % W;
      if (x > 0 && mask[c - 1] === val && !label[c - 1]) (label[c - 1] = id), (q[tail++] = c - 1);
      if (x < W - 1 && mask[c + 1] === val && !label[c + 1]) (label[c + 1] = id), (q[tail++] = c + 1);
      if (c >= W && mask[c - W] === val && !label[c - W]) (label[c - W] = id), (q[tail++] = c - W);
      if (c + W < n && mask[c + W] === val && !label[c + W]) (label[c + W] = id), (q[tail++] = c + W);
    }
    sizes.push(tail);
  }
  return { label, sizes };
}

class MinHeapF {
  keys: Float64Array;
  ids: Int32Array;
  size = 0;
  constructor(cap: number) {
    this.keys = new Float64Array(cap + 1);
    this.ids = new Int32Array(cap + 1);
  }
  push(k: number, id: number): void {
    let i = this.size++;
    const keys = this.keys;
    const ids = this.ids;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      keys[i] = keys[p];
      ids[i] = ids[p];
      i = p;
    }
    keys[i] = k;
    ids[i] = id;
  }
  pop(): number {
    const keys = this.keys;
    const ids = this.ids;
    const top = ids[0];
    const n = --this.size;
    if (n > 0) {
      const k = keys[n];
      const id = ids[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= k) break;
        keys[i] = keys[c];
        ids[i] = ids[c];
        i = c;
      }
      keys[i] = k;
      ids[i] = id;
    }
    return top;
  }
}

/**
 * Vegetation and soil quality for every land tile, from its biome, moisture and distance to fresh water.
 * `keepFlora`: the flora layer is already known (real places) — only clamp it to what the biome allows.
 */
export function growFlora(world: World, nFlora: Simplex2, nFert: Simplex2, dRiver: Float32Array, keepFlora = false): void {
  const W = world.width;
  const H = world.height_;
  const { biome, moisture: moist, height: h } = world;
  const flora = world.flora;
  const fert = world.fertility;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const b = biome[i];
      if (b <= Biome.Lake) continue;
      const patch = fbm01(nFlora, x / 7, y / 7, 3);
      const m = moist[i] / 255;
      let fl = 0;
      switch (b) {
        case Biome.Forest:
          fl = patch > 0.62 ? 3 : patch > 0.3 ? 2 : 1;
          if (m > 0.7 && fl < 3) fl++;
          break;
        case Biome.Rainforest:
          fl = patch > 0.25 ? 3 : 2;
          break;
        case Biome.Taiga:
          fl = patch > 0.55 ? 3 : patch > 0.25 ? 2 : 1;
          break;
        case Biome.Swamp:
          fl = patch > 0.5 ? 2 : 1;
          break;
        case Biome.Grassland:
          fl = patch > 0.74 ? 2 : patch > 0.58 ? 1 : 0;
          break;
        case Biome.Savanna:
          fl = patch > 0.72 ? 1 : 0;
          break;
        case Biome.Steppe:
          fl = patch > 0.82 ? 1 : 0;
          break;
        case Biome.Tundra:
          fl = patch > 0.78 ? 1 : 0;
          break;
        case Biome.Mountain:
          fl = h[i] <= MOUNTAIN_LEVEL + 4 && patch > 0.6 ? 1 : 0;
          break;
        case Biome.Desert:
          fl = 0;
          break;
      }
      if (fl > 0 && dRiver[i] <= 1.5 && b !== Biome.Desert) fl = Math.min(fl + 1, b === Biome.Grassland ? 2 : 3);
      flora[i] = keepFlora ? Math.min(flora[i], FLORA_MAX[b] ?? 0) : fl;

      const [lo, hi] = FERT_RANGE[b];
      const ideal = 1 - Math.abs(m - 0.5) * 1.6;
      let q = 0.4 * fbm01(nFert, x / 9, y / 9, 3) + 0.4 * clamp(ideal, 0, 1) + (dRiver[i] <= 1.5 ? 0.25 : dRiver[i] <= 3 ? 0.1 : 0);
      if (h[i] > SEA_LEVEL + 15) q *= 0.8;
      fert[i] = clamp(Math.round(lo + (hi - lo) * clamp(q, 0, 1)), lo, hi);
    }
  }
}

export function generateWorld(world: World, rng: Rng, opts: WorldgenOpts = {}): void {
  const W = world.width;
  const H = world.height_;
  const n = W * H;
  const layout = opts.layout ?? 'continents';
  const landFrac = clamp(opts.landFraction ?? 0.42, 0.06, 0.9);
  const tempShift = clamp(opts.temperature ?? 0, -1, 1);
  const moistShift = clamp(opts.moisture ?? 0, -1, 1);
  const seed = () => rng.int(1, 0x7fffffff);

  const nWX = new Simplex2(seed());
  const nWY = new Simplex2(seed());
  const nShape = new Simplex2(seed());
  const nDetail = new Simplex2(seed());
  const nHills = new Simplex2(seed());
  const nZone = new Simplex2(seed());
  const nRidge = new Simplex2(seed());
  const nUpland = new Simplex2(seed());
  const nSummit = new Simplex2(seed());
  const nTrench = new Simplex2(seed());
  const nTemp = new Simplex2(seed());
  const nMoist = new Simplex2(seed());
  const nFlora = new Simplex2(seed());
  const nFert = new Simplex2(seed());
  const nDepth = new Simplex2(seed());
  const resRng = rng; // resources draw directly from the world rng

  world.height.fill(0);
  world.biome.fill(0);
  world.flora.fill(0);
  world.resource.fill(0);
  world.fertility.fill(0);
  world.temperature.fill(0);
  world.moisture.fill(0);
  world.river.fill(0);
  world.fire.fill(0);

  // ---------------- 1. land mask ----------------
  const wx = new Float32Array(n);
  const wy = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      wx[i] = x + fbm(nWX, x / 60, y / 60, 3) * 26;
      wy[i] = y + fbm(nWY, x / 60 + 100, y / 60 + 100, 3) * 26;
    }
  }
  const blobs = makeBlobs(rng, W, H, layout, landFrac);
  const noiseAmp = layout === 'archipelago' ? 0.6 : 0.55;
  const noiseFreq = layout === 'archipelago' ? 1 / 30 : 1 / 46;
  const f = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let s = -10;
      for (const b of blobs) {
        const u = wx[i] - b.cx;
        const v = wy[i] - b.cy;
        const ru = (u * b.cs + v * b.sn) / b.ax;
        const rv = (-u * b.sn + v * b.cs) / b.ay;
        const sv = 1 - Math.sqrt(ru * ru + rv * rv);
        if (sv > s) s = sv;
      }
      s += noiseAmp * fbm(nShape, x * noiseFreq, y * noiseFreq, 5) + 0.1 * fbm(nDetail, x / 11, y / 11, 3);
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (e < 4) s = -10;
      else if (e < 14) {
        const k = 1 - (e - 4) / 10;
        s -= k * k * 0.8;
      }
      f[i] = s;
    }
  }
  const land = new Uint8Array(n);
  const sorted = Float32Array.from(f).sort();
  const thr = sorted[clamp(Math.floor((1 - (landFrac + 0.004)) * n), 0, n - 1)];
  for (let i = 0; i < n; i++) land[i] = f[i] > thr ? 1 : 0;

  // cleanup: drop specks, fill small enclosed water
  {
    const minIsland = layout === 'archipelago' ? 3 : 10;
    const lc = components(land, 1, W, H);
    for (let i = 0; i < n; i++) if (land[i] && lc.sizes[lc.label[i]] < minIsland) land[i] = 0;
    const wc = components(land, 0, W, H);
    const outer = wc.label[0]; // border is always ocean
    for (let i = 0; i < n; i++) if (!land[i] && wc.label[i] !== outer && wc.sizes[wc.label[i]] < 150) land[i] = 1;
  }

  // ---------------- 2. elevation ----------------
  const waterMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) waterMask[i] = land[i] ? 0 : 1;
  const dLand = distTransform(waterMask, W, H); // land tiles: distance to water (>=1)
  const dWater = distTransform(land, W, H); // water tiles: distance to land (>=1)

  const E = new Float32Array(n); // continuous elevation in height levels
  // Above the knee, heights are compressed smoothly so summits keep their shape instead of clipping flat.
  const knee = SEA_LEVEL + 66;
  const headroom = MAX_HEIGHT - knee;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const px = wx[i];
      const py = wy[i];
      if (!land[i]) {
        // a shallow shelf, then a long fall to the abyss, cut by deep trenches
        const d = dWater[i];
        let depth = d <= 1 ? 1.5 : d <= 4 ? 1.5 + (d - 1) * 1.1 : 4.8 + (d - 4) * 0.85;
        depth += fbm(nDepth, x / 18, y / 18, 2) * 2.5 * smoothstep(1, 6, d);
        depth += Math.pow(ridged(nTrench, px / 55, py / 55, 3), 3) * 15 * smoothstep(4, 14, d);
        E[i] = SEA_LEVEL - clamp(depth, 1, SEA_LEVEL);
        continue;
      }
      const dl = dLand[i] - 1;
      const base = TUNING.coastalRamp * smoothstep(0, 24, dl) + 0.4;
      const hills = fbm01(nHills, px / 26, py / 26, 4) * TUNING.hillAmp * (0.3 + 0.7 * smoothstep(0, 10, dl));
      const upland = smoothstep(0.38, 0.78, fbm01(nUpland, x / 58, y / 58, 3)) * TUNING.uplandAmp * smoothstep(2, 16, dl);
      const zone =
        smoothstep(TUNING.mountainZoneLo, TUNING.mountainZoneHi, fbm01(nZone, x / 72, y / 72, 3)) * smoothstep(1, 16, dl);
      let mount = 0;
      if (zone > 0) {
        // a power curve (never saturating) keeps every ridge pointed; summit noise varies the peak heights
        const r = ridged(nRidge, px / TUNING.ridgeScale, py / TUNING.ridgeScale, 4);
        const summit = 0.6 + 0.8 * fbm01(nSummit, px / 21, py / 21, 2);
        mount = zone * (TUNING.mountainAmp * Math.pow(r, TUNING.crestSharpness) * summit + TUNING.foothillAmp * r);
      }
      let e = SEA_LEVEL + base + hills + upland + mount + fbm(nDetail, x / 9 + 50, y / 9 + 50, 2) * 0.9;
      if (e > knee) e = knee + headroom * (1 - Math.exp(-(e - knee) / headroom));
      E[i] = Math.max(e, SEA_LEVEL + 0.05);
    }
  }
  erode(E, land, W, H, TUNING.talus, TUNING.erosionPasses);

  // ---------------- 3. moisture (pre-hydrology) ----------------
  const moist01 = new Float32Array(n);
  {
    const rain = new Float32Array(n);
    for (let y = 0; y < H; y++) {
      const e = Math.abs((2 * y) / (H - 1) - 1);
      const dir = e < 0.4 ? -1 : 1;
      let c = 0.7;
      let prev = SEA_LEVEL - 1;
      for (let k = 0; k < W; k++) {
        const x = dir > 0 ? k : W - 1 - k;
        const i = y * W + x;
        if (!land[i]) {
          c = Math.min(1, c + 0.16);
          prev = E[i];
          rain[i] = c;
        } else {
          const dh = Math.max(0, E[i] - prev);
          const precip = c * (0.02 + 0.035 * dh);
          c = Math.max(0, c - precip) + 0.0035;
          if (c > 1) c = 1;
          rain[i] = Math.min(1, c * 0.8 + Math.min(0.45, precip * 4));
          prev = E[i];
        }
      }
    }
    // smooth rain horizontally+vertically (kills streaks)
    const tmp = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          let s = rain[i] * 2;
          let w = 2;
          if (y > 0) (s += rain[i - W]), w++;
          if (y < H - 1) (s += rain[i + W]), w++;
          if (x > 0) (s += rain[i - 1]), w++;
          if (x < W - 1) (s += rain[i + 1]), w++;
          tmp[i] = s / w;
        }
      }
      rain.set(tmp);
    }
    for (let y = 0; y < H; y++) {
      const e = Math.abs((2 * y) / (H - 1) - 1);
      const latWet = 0.5 + 0.5 * Math.cos(2.5 * Math.PI * e);
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const nz = fbm01(nMoist, x / 38, y / 38, 4);
        moist01[i] = 0.26 * nz + 0.38 * rain[i] * (0.5 + 0.5 * latWet) + 0.3 * latWet + 0.08 + moistShift * 0.28;
      }
    }
  }
  const runoff = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const m = clamp((moist01[i] - 0.05) * 1.15, 0, 1);
    runoff[i] = 0.12 + Math.pow(m, 1.6) * 1.7 + (E[i] >= MOUNTAIN_LEVEL ? 0.6 : 0);
  }

  // ---------------- 4. hydrology (priority-flood on continuous elevation) ----------------
  const fill = new Float32Array(n);
  const flowTo = new Int32Array(n).fill(-1);
  const visited = new Uint8Array(n);
  const order: number[] = [];
  {
    const heap = new MinHeapF(n);
    let counter = 0;
    for (let i = 0; i < n; i++) {
      if (land[i]) continue;
      visited[i] = 1;
      fill[i] = E[i];
      const x = i % W;
      if ((x > 0 && land[i - 1]) || (x < W - 1 && land[i + 1]) || (i >= W && land[i - W]) || (i + W < n && land[i + W]))
        heap.push(E[i] + counter++ * 1e-8, i);
    }
    while (heap.size > 0) {
      const c = heap.pop();
      if (land[c]) order.push(c);
      const x = c % W;
      const fc = fill[c];
      for (let d = 0; d < 4; d++) {
        let nb: number;
        if (d === 0) {
          if (x === 0) continue;
          nb = c - 1;
        } else if (d === 1) {
          if (x === W - 1) continue;
          nb = c + 1;
        } else if (d === 2) {
          if (c < W) continue;
          nb = c - W;
        } else {
          if (c + W >= n) continue;
          nb = c + W;
        }
        if (visited[nb]) continue;
        visited[nb] = 1;
        flowTo[nb] = c;
        fill[nb] = Math.max(E[nb], fc);
        heap.push(fill[nb] + counter++ * 1e-8, nb);
      }
    }
  }

  // lakes: kept depressions
  const isLake = new Uint8Array(n);
  {
    const depr = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (land[i] && fill[i] - E[i] > 0.3) depr[i] = 1;
    const dc = components(depr, 1, W, H);
    let landCount = 0;
    for (let i = 0; i < n; i++) landCount += land[i];
    const ids: number[] = [];
    for (let k = 1; k < dc.sizes.length; k++) if (dc.sizes[k] >= 4 && dc.sizes[k] <= 260) ids.push(k);
    ids.sort((a, b) => dc.sizes[b] - dc.sizes[a]);
    let budget = Math.floor(landCount * TUNING.lakeBudget);
    const keep = new Set<number>();
    for (const k of ids) {
      if (dc.sizes[k] > budget) continue;
      keep.add(k);
      budget -= dc.sizes[k];
    }
    for (let i = 0; i < n; i++) if (depr[i] && keep.has(dc.label[i])) isLake[i] = 1;
  }

  // Heights. Only kept lakes are flat. Every other hollow keeps its natural shape: instead of filling it
  // (which leaves a plateau at the rim height) a channel is cut through the rim so water still runs out.
  const h = world.height;
  {
    const surf = Float32Array.from(E);
    const rim = new Float32Array(n); // lowest level a lake shore may be cut to
    for (let i = 0; i < n; i++) {
      if (!isLake[i]) continue;
      surf[i] = fill[i];
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j >= 0 && j < n && land[j] && !isLake[j]) rim[j] = Math.max(rim[j], fill[i]);
      }
    }
    for (let i = 0; i < n; i++) if (rim[i] > surf[i]) surf[i] = rim[i];
    // upstream tiles first, so each cut carries on downstream
    for (let k = order.length - 1; k >= 0; k--) {
      const i = order[k];
      const to = flowTo[i];
      if (to >= 0 && land[to] && !isLake[to] && surf[to] > surf[i]) surf[to] = Math.max(surf[i], rim[to]);
    }
    for (let i = 0; i < n; i++) {
      if (land[i]) h[i] = clamp(Math.round(surf[i]), SEA_LEVEL, MAX_HEIGHT);
      else h[i] = clamp(Math.round(E[i]), 0, SEA_LEVEL - 1);
    }
  }

  // flow accumulation
  const acc = new Float32Array(n);
  for (let i = 0; i < n; i++) acc[i] = land[i] ? runoff[i] : 0;
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k];
    const to = flowTo[i];
    if (to >= 0 && land[to]) acc[to] += acc[i];
  }
  const accs: number[] = [];
  for (let i = 0; i < n; i++) if (land[i] && !isLake[i]) accs.push(acc[i]);
  accs.sort((a, b) => a - b);
  const T1 = Math.max(10, accs.length ? accs[Math.floor(accs.length * TUNING.riverQuantile)] : 10);
  const river = world.river;
  for (let i = 0; i < n; i++) {
    if (!land[i] || isLake[i]) continue;
    const a = acc[i];
    if (a >= T1) river[i] = a >= T1 * 14 ? 3 : a >= T1 * 4 ? 2 : 1;
  }
  // carve valleys (monotone, never next to lakes)
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (river[i] < 2 || isLake[i]) continue;
    const x = i % W;
    if (
      (x > 0 && isLake[i - 1]) || (x < W - 1 && isLake[i + 1]) || (i >= W && isLake[i - W]) || (i + W < n && isLake[i + W])
    )
      continue;
    const to = flowTo[i];
    const floor = to >= 0 && land[to] ? h[to] : SEA_LEVEL;
    h[i] = Math.max(floor, SEA_LEVEL, h[i] - 1);
  }

  // make sure worlds have a few lakes: carve small ones in flat wet lowlands along rivers
  {
    let lakeTiles = 0;
    let landCount = 0;
    for (let i = 0; i < n; i++) {
      lakeTiles += isLake[i];
      landCount += land[i];
    }
    const want = Math.floor(landCount / 4500);
    let lakes = 0; // count components roughly
    {
      const lc = components(isLake, 1, W, H);
      lakes = lc.sizes.length - 1;
    }
    let attempts = 0;
    while (lakes < want && attempts++ < 400) {
      const i = rng.int(0, n - 1);
      if (!land[i] || isLake[i] || river[i] === 0 || h[i] <= SEA_LEVEL + 2 || h[i] >= MOUNTAIN_LEVEL - 6) continue;
      const x = i % W;
      const y = (i / W) | 0;
      if (x < 4 || y < 4 || x > W - 5 || y > H - 5) continue;
      // candidate blob: neighbours at same or higher height, not river-mouth region
      const cells: number[] = [i];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
        const j = (y + dy) * W + (x + dx);
        if (land[j] && !isLake[j] && h[j] >= h[i] && h[j] <= h[i] + 2 && rng.next() < 0.7) cells.push(j);
      }
      if (cells.length < 3) continue;
      // lake tiles sit at the lowest level of the blob; nothing around may be lower (so it stays enclosed)
      const level = h[i];
      let ok = true;
      for (const c of cells) {
        const cx = c % W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx;
          const ny = ((c / W) | 0) + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (!land[j]) ok = false;
        }
      }
      if (!ok) continue;
      // lake at its own height; raise members to a common level so the rim rule holds, and lift any lower neighbour
      for (const c of cells) {
        h[c] = level;
        isLake[c] = 1;
        river[c] = 0;
      }
      for (const c of cells) {
        const cx = c % W;
        const cy = (c / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const j = (cy + dy) * W + (cx + dx);
          if (!isLake[j] && h[j] < level) h[j] = level;
        }
      }
      lakes++;
    }
  }
  for (let i = 0; i < n; i++) if (isLake[i]) river[i] = 0;

  // ---------------- 5. temperature & final moisture ----------------
  const temp = world.temperature;
  const moist = world.moisture;
  // distance to river for boosts
  const riverSrc = new Uint8Array(n);
  for (let i = 0; i < n; i++) riverSrc[i] = river[i] > 0 || isLake[i] ? 1 : 0;
  const dRiver = distTransform(riverSrc, W, H);
  for (let y = 0; y < H; y++) {
    const e = Math.abs((2 * y) / (H - 1) - 1);
    const lat = 1.04 - 1.1 * e;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const lvl = Math.max(0, h[i] - SEA_LEVEL);
      // colder with altitude, capped so the tallest peaks do not freeze the whole scale
      let t = lat + fbm(nTemp, x / 55, y / 55, 3) * 0.08 - Math.min(0.34, lvl * 0.0075) + tempShift * 0.2;
      if (!land[i]) t += 0.03; // oceans are milder
      temp[i] = clamp(Math.round(t * 255), 0, 255);
      let m = (moist01[i] - 0.05) * 1.15;
      if (land[i] && dRiver[i] <= 3) m += (4 - dRiver[i]) * 0.045;
      moist[i] = clamp(Math.round(m * 255), 0, 255);
    }
  }

  // ---------------- 6. biomes ----------------
  const biome = world.biome;
  const seaAdj = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (h[ny * W + nx] < SEA_LEVEL) return true;
      }
    }
    return false;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (h[i] < SEA_LEVEL) {
        const nearLand =
          (x > 0 && h[i - 1] >= SEA_LEVEL) || (x < W - 1 && h[i + 1] >= SEA_LEVEL) || (y > 0 && h[i - W] >= SEA_LEVEL) || (y < H - 1 && h[i + W] >= SEA_LEVEL);
        biome[i] = SEA_LEVEL - h[i] <= COAST_DEPTH || nearLand ? Biome.Coast : Biome.Ocean;
      } else if (isLake[i]) biome[i] = Biome.Lake;
      else biome[i] = classifyLand(h[i], temp[i], moist[i], seaAdj(x, y));
    }
  }

  // volcanic wasteland patches near the highest peaks
  {
    const peaks: number[] = [];
    for (let i = 0; i < n; i++) if (h[i] >= MOUNTAIN_LEVEL + 4 && biome[i] !== Biome.Ice) peaks.push(i);
    const count = peaks.length ? 1 + Math.floor(n / 30000) : 0;
    for (let k = 0; k < count; k++) {
      const c = peaks[rng.int(0, peaks.length - 1)];
      const cx = c % W;
      const cy = (c / W) | 0;
      const r = rng.range(2, 3.2);
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (h[j] < SEA_LEVEL || isLake[j]) continue;
          if (Math.hypot(dx, dy) + (hash2(nx, ny, 7) - 0.5) * 1.4 <= r) biome[j] = Biome.Wasteland;
        }
      }
    }
  }

  // ---------------- 7. flora & fertility ----------------
  growFlora(world, nFlora, nFert, dRiver);

  // ---------------- 8. resources ----------------
  const nearLand = new Uint8Array(n);
  for (let i = 0; i < n; i++) nearLand[i] = !land[i] && dWater[i] <= 3.2 ? 1 : 0;
  placeResources(world, resRng, nearLand);

  markAllDirty(world);
}

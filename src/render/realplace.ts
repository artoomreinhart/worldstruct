// Real places: draws the surveyed shapes of a place's buildings and roads (world.ext.place.shapes) —
// every footprint extruded from its real base to its real height, every road a ribbon of its real width
// laid over the terrain — instead of the per-tile building models and road decals of invented worlds.

import * as THREE from 'three';
import { Biome, CHUNK, Structure } from '../core/constants';
import { NO_ANCHOR, SHAPE_SCALE, type PlaceLabels, type PlaceShapes } from '../core/terrain';
import type { World } from '../core/types';
import { s2l } from './palette';

/** Where the geometry goes: the chunk's merged decor mesh (colours in linear rgb). */
export interface QuadSink {
  quadLin(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    r: number, g: number, b: number,
  ): void;
}

export interface RealPlace {
  /** Roads are drawn from their real lines: the tile road decals are not wanted. */
  readonly hasRoads: boolean;
  /** Conservative extra bounds of surveyed buildings whose footprint or roof crosses a chunk. */
  readonly chunkTops: Float32Array;
  readonly chunkReach: Float32Array;
  /** True when the tile's structure is shown by a real building, so no tile model is wanted. */
  covers(i: number): boolean;
  /** Add the buildings and roads of chunk (cx, cy) to `sink`. */
  build(sink: QuadSink, cx: number, cy: number, cleared?: (x: number, y: number) => boolean): void;
}

type Lin = [number, number, number];
const lin = (hex: number): Lin => [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)];
const pal = (list: number[]): Lin[] => list.map(lin);

const WALLS = [
  pal([0xe9dfc8, 0xdccdaa, 0xcdb48c, 0xc48a66, 0xb06a4c, 0xf0ece2, 0xd5d2c8, 0xbfb6a6]), // homes
  pal([0xc3ccd3, 0xa9b8c4, 0xd9d7d0, 0x93a7b6, 0xe2dccf]), // commerce
  pal([0xc5c8c9, 0xafb3b4, 0xcfc8b9, 0x9aa3a8]), // industry
];
const TOWERS = pal([0x9db9cc, 0x86a5ba, 0xb3c6d0, 0xc9cfd2]);
const PITCHED = pal([0xa9553e, 0x8c4a38, 0x6b4a3c, 0x5c6168, 0x7d8388]);
const FLAT = pal([0x9b9d9c, 0x868a8b, 0xb1afa6, 0x74787c, 0xa39a8c]);
const STONE = lin(0xb9b3a4);
const PLANT = lin(0xd3d6d8);
const WINDOW = lin(0x2e4053);
const GLASS = lin(0x3d6582);

/** Road surfaces by PlaceShapes.roadKind: colour, height above the ground, and an optional wider underlay. */
const ROADS: Array<{ col: Lin; y: number; under?: { col: Lin; extra: number } }> = [
  { col: lin(0x4b4e57), y: 0.014, under: { col: lin(0xa9a79c), extra: 1.4 } }, // asphalt between pavements
  { col: lin(0xa58d62), y: 0.01 }, // track
  { col: lin(0xbfae86), y: 0.011 }, // footpath
  { col: lin(0xc9c4b6), y: 0.012 }, // paved walk
  { col: lin(0x5d564e), y: 0.016, under: { col: lin(0x8d857a), extra: 0.9 } }, // rails on ballast
];
const UNDER_Y = 0.008;
const BATTLE_SQUASH = 0.14;

function hash(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Clip a convex polygon (flat x,y list) to the unit square at (tx, ty). Returns the vertex count in `out`. */
function clipToTile(poly: number[], count: number, tx: number, ty: number, out: number[], tmp: number[]): number {
  let src = poly;
  let n = count;
  let dst = tmp;
  for (let side = 0; side < 4; side++) {
    const axis = side < 2 ? 0 : 1;
    const bound = side === 0 ? tx : side === 1 ? tx + 1 : side === 2 ? ty : ty + 1;
    const keepAbove = side % 2 === 0;
    let m = 0;
    for (let k = 0; k < n; k++) {
      const ax = src[k * 2];
      const ay = src[k * 2 + 1];
      const j = (k + 1) % n;
      const bx = src[j * 2];
      const by = src[j * 2 + 1];
      const av = axis === 0 ? ax : ay;
      const bv = axis === 0 ? bx : by;
      const ain = keepAbove ? av >= bound : av <= bound;
      const bin = keepAbove ? bv >= bound : bv <= bound;
      if (ain) {
        dst[m * 2] = ax;
        dst[m * 2 + 1] = ay;
        m++;
      }
      if (ain !== bin) {
        const t = (bound - av) / (bv - av);
        dst[m * 2] = ax + (bx - ax) * t;
        dst[m * 2 + 1] = ay + (by - ay) * t;
        m++;
      }
    }
    n = m;
    if (n < 3) return 0;
    src = dst;
    dst = dst === tmp ? out : tmp;
  }
  if (src !== out) for (let k = 0; k < n * 2; k++) out[k] = src[k];
  return n;
}

export function createRealPlace(world: World, floorY: (w: World, i: number) => number): RealPlace | null {
  const geo = world.geo;
  const shapes = (world.ext.place as PlaceLabels | undefined)?.shapes as PlaceShapes | undefined;
  if (!geo || geo.kind !== 'local' || !shapes || !shapes.partTop) return null;
  const W = world.width;
  const H = world.height_;
  const mpt = geo.metersPerTile;
  const chunksX = Math.ceil(W / CHUNK);
  const chunksY = Math.ceil(H / CHUNK);
  const S = SHAPE_SCALE;
  const { coords, ringStart, partRing, partTop, partBase, partColor, partKind, partAnchor, covered, roadCoords, roadStart, roadWidth, roadKind } = shapes;

  // ---- which chunk draws what: a building belongs to the chunk under its middle, a road segment to
  // every chunk it crosses
  const chunkTops = new Float32Array(chunksX * chunksY);
  const chunkReach = new Float32Array(chunksX * chunksY);
  const partsOf: number[][] = Array.from({ length: chunksX * chunksY }, () => []);
  const segsOf: number[][] = Array.from({ length: chunksX * chunksY }, () => []); // pairs: line, first vertex
  const clampX = (x: number): number => Math.max(0, Math.min(W - 1, x));
  const clampY = (y: number): number => Math.max(0, Math.min(H - 1, y));
  for (let p = 0; p < partTop.length; p++) {
    const r = partRing[p];
    let sx = 0;
    let sy = 0;
    const v0 = ringStart[r];
    const v1 = ringStart[r + 1];
    for (let v = v0; v < v1; v++) {
      sx += coords[v * 2];
      sy += coords[v * 2 + 1];
    }
    const cx = clampX(Math.floor(sx / (v1 - v0) / S));
    const cy = clampY(Math.floor(sy / (v1 - v0) / S));
    const ci = ((cy / CHUNK) | 0) * chunksX + ((cx / CHUNK) | 0);
    partsOf[ci].push(p);
    chunkTops[ci] = Math.max(chunkTops[ci], (partTop[p] / 10 + 5) / mpt);
    for (let v = v0; v < v1; v++) {
      const reach = Math.max(Math.abs(coords[v * 2] / S - cx), Math.abs(coords[v * 2 + 1] / S - cy));
      chunkReach[ci] = Math.max(chunkReach[ci], reach);
    }
  }
  for (let l = 0; l < roadWidth.length; l++) {
    const reach = roadWidth[l] / 10 / mpt + 0.35;
    for (let v = roadStart[l]; v + 1 < roadStart[l + 1]; v++) {
      const x0 = roadCoords[v * 2] / S;
      const y0 = roadCoords[v * 2 + 1] / S;
      const x1 = roadCoords[v * 2 + 2] / S;
      const y1 = roadCoords[v * 2 + 3] / S;
      const ca = (clampX(Math.floor(Math.min(x0, x1) - reach)) / CHUNK) | 0;
      const cb = (clampX(Math.floor(Math.max(x0, x1) + reach)) / CHUNK) | 0;
      const cc = (clampY(Math.floor(Math.min(y0, y1) - reach)) / CHUNK) | 0;
      const cd = (clampY(Math.floor(Math.max(y0, y1) + reach)) / CHUNK) | 0;
      for (let cy = cc; cy <= cd; cy++) for (let cx = ca; cx <= cb; cx++) segsOf[cy * chunksX + cx].push(l, v);
    }
  }

  const quad = [0, 0, 0, 0, 0, 0, 0, 0];
  const clipped: number[] = new Array(32).fill(0);
  const scratch: number[] = new Array(32).fill(0);

  /** A flat ribbon from (x0,y0) to (x1,y1), half-width hw, draped tile by tile over the chunk's terrain. */
  function ribbon(sink: QuadSink, x0: number, y0: number, x1: number, y1: number, hw: number, col: Lin, lift: number, tx0: number, ty0: number, tx1: number, ty1: number): void {
    let dx = x1 - x0;
    let dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) return;
    dx /= len;
    dy /= len;
    // square ends, so consecutive segments overlap and corners are filled
    const ax = x0 - dx * hw;
    const ay = y0 - dy * hw;
    const bx = x1 + dx * hw;
    const by = y1 + dy * hw;
    const nx = -dy * hw;
    const ny = dx * hw;
    quad[0] = ax + nx; quad[1] = ay + ny;
    quad[2] = bx + nx; quad[3] = by + ny;
    quad[4] = bx - nx; quad[5] = by - ny;
    quad[6] = ax - nx; quad[7] = ay - ny;
    const ta = Math.max(tx0, Math.floor(Math.min(quad[0], quad[2], quad[4], quad[6])));
    const tb = Math.min(tx1 - 1, Math.floor(Math.max(quad[0], quad[2], quad[4], quad[6])));
    const tc = Math.max(ty0, Math.floor(Math.min(quad[1], quad[3], quad[5], quad[7])));
    const td = Math.min(ty1 - 1, Math.floor(Math.max(quad[1], quad[3], quad[5], quad[7])));
    for (let ty = tc; ty <= td; ty++) {
      for (let tx = ta; tx <= tb; tx++) {
        const i = ty * W + tx;
        if (world.biome[i] <= Biome.Lake) continue;
        const n = clipToTile(quad, 4, tx, ty, clipped, scratch);
        if (n < 3) continue;
        const y = floorY(world, i) + lift;
        // fan; tile t spans t..t+1 on the grid and t-0.5..t+0.5 in the scene
        const fx = clipped[0] - 0.5;
        const fz = clipped[1] - 0.5;
        for (let k = 1; k + 1 < n; k++) {
          const px = clipped[k * 2] - 0.5;
          const pz = clipped[k * 2 + 1] - 0.5;
          const qx = clipped[k * 2 + 2] - 0.5;
          const qz = clipped[k * 2 + 3] - 0.5;
          sink.quadLin(fx, y, fz, px, y, pz, qx, y, qz, qx, y, qz, 0, 1, 0, col[0], col[1], col[2]);
        }
      }
    }
  }

  const tri = (sink: QuadSink, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, col: Lin): void => {
    // face normal, turned upwards (roofs) — the sink winds the triangle to match
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    sink.quadLin(ax, ay, az, bx, by, bz, cx, cy, cz, cx, cy, cz, nx / l, ny / l, nz / l, col[0], col[1], col[2]);
  };

  function building(sink: QuadSink, p: number, cleared?: (x: number, y: number) => boolean): void {
    const anchor = partAnchor[p];
    let squash = 1;
    if (anchor !== NO_ANCHOR) {
      const st = world.structure[anchor];
      if (st === 0 || st === Structure.Ruin) return; // razed, burnt down or built over
      if (cleared?.(anchor % W, (anchor / W) | 0)) squash = BATTLE_SQUASH;
    }
    const r0 = partRing[p];
    const r1 = partRing[p + 1];
    const o0 = ringStart[r0];
    const o1 = ringStart[r0 + 1];
    const nOuter = o1 - o0;
    if (nOuter < 3) return;

    // ---- the ground it stands on
    let sx = 0;
    let sy = 0;
    let lo = Infinity;
    let hi = -Infinity;
    let area2 = 0;
    for (let v = o0; v < o1; v++) {
      const x = coords[v * 2] / S;
      const y = coords[v * 2 + 1] / S;
      const w = v + 1 < o1 ? v + 1 : o0;
      area2 += x * (coords[w * 2 + 1] / S) - (coords[w * 2] / S) * y;
      sx += x;
      sy += y;
      const i = clampY(Math.floor(y)) * W + clampX(Math.floor(x));
      if (world.biome[i] > Biome.Lake) {
        const f = floorY(world, i);
        if (f < lo) lo = f;
        if (f > hi) hi = f;
      }
    }
    if (lo === Infinity) return; // stands in water
    const mx = sx / nOuter;
    const my = sy / nOuter;
    const mi = clampY(Math.floor(my)) * W + clampX(Math.floor(mx));
    const ref = world.biome[mi] > Biome.Lake ? floorY(world, mi) : lo;
    const areaM = (Math.abs(area2) / 2) * mpt * mpt;
    const topM = partTop[p] / 10;
    const baseM = partBase[p] / 10;
    const up = squash / mpt; // metres -> scene units
    let roofY = ref + topM * up;
    if (baseM === 0 && roofY < hi + 0.12) roofY = hi + 0.12;
    const footY = baseM > 0 ? ref + baseM * up : lo;
    if (roofY - footY < 0.02) return;

    // ---- colours
    const seed = hash(Math.round(mx * 7), Math.round(my * 7));
    const seed2 = hash(Math.round(my * 5) + 17, Math.round(mx * 5) + 3);
    const tall = topM >= 45;
    const mapped = partColor[p];
    const monument = partKind[p] === 3;
    const walls = WALLS[partKind[p]] ?? WALLS[0];
    const wall = mapped ? lin(mapped) : monument ? STONE : tall ? TOWERS[(seed * TOWERS.length) | 0] : walls[(seed * walls.length) | 0];
    const glass = tall && !mapped ? GLASS : WINDOW;
    // slender things — masts, statues, lattice towers, chimneys — have no rows of windows
    const slender = monument || topM - baseM > 5 * Math.sqrt(Math.max(areaM, 1)) || (baseM > 0 && areaM < 40);

    // ---- roof shape: small plain houses get a pitched roof, everything else a flat one
    const holes = r1 - r0 - 1;
    const small = baseM === 0 && holes === 0 && topM <= 12 && squash === 1;
    let pitch = 0; // 0 flat, 1 hipped ridge, 2 pyramid
    let roofM = 0;
    let shortM = 0;
    let turn = 0;
    if (small && nOuter === 4 && areaM <= 420 && areaM >= 14) {
      const e0 = Math.hypot(coords[o0 * 2 + 2] - coords[o0 * 2], coords[o0 * 2 + 3] - coords[o0 * 2 + 1]) / S * mpt;
      const e1 = Math.hypot(coords[o0 * 2 + 4] - coords[o0 * 2 + 2], coords[o0 * 2 + 5] - coords[o0 * 2 + 3]) / S * mpt;
      turn = e0 >= e1 ? 0 : 1;
      shortM = Math.min(e0, e1);
      if (shortM >= 3) {
        pitch = 1;
        roofM = Math.min(0.34 * shortM, topM * 0.45, 4.2);
      }
    } else if (small && nOuter <= 8 && areaM <= 200 && areaM >= 14) {
      pitch = 2;
      roofM = Math.min(2.6, topM * 0.4);
    }
    const eaveY = roofY - roofM * up;
    const roofCol = monument ? wall : pitch ? PITCHED[(seed2 * PITCHED.length) | 0] : FLAT[(seed2 * FLAT.length) | 0];

    // ---- walls, with a band of windows per storey
    const wallM = (eaveY - footY) / up;
    const storeys = Math.max(1, Math.min(60, Math.round(wallM / 3.1)));
    const sh = (eaveY - footY) / storeys;
    const windows = !slender && wallM >= 2.3;
    for (let r = r0; r < r1; r++) {
      const v0 = ringStart[r];
      const v1 = ringStart[r + 1];
      if (v1 - v0 < 3) continue;
      let a2 = 0;
      for (let v = v0; v < v1; v++) {
        const w = v + 1 < v1 ? v + 1 : v0;
        a2 += coords[v * 2] * coords[w * 2 + 1] - coords[w * 2] * coords[v * 2 + 1];
      }
      // outward for the outline, into the courtyard for a hole
      const sign = (a2 > 0 ? 1 : -1) * (r === r0 ? 1 : -1);
      for (let v = v0; v < v1; v++) {
        const w = v + 1 < v1 ? v + 1 : v0;
        const ax = coords[v * 2] / S - 0.5;
        const az = coords[v * 2 + 1] / S - 0.5;
        const bx = coords[w * 2] / S - 0.5;
        const bz = coords[w * 2 + 1] / S - 0.5;
        const ex = bx - ax;
        const ez = bz - az;
        const el = Math.hypot(ex, ez);
        if (el < 1e-4) continue;
        const nx = (ez / el) * sign;
        const nz = (-ex / el) * sign;
        sink.quadLin(ax, footY, az, bx, footY, bz, bx, eaveY, bz, ax, eaveY, az, nx, 0, nz, wall[0], wall[1], wall[2]);
        const lenM = el * mpt;
        if (!windows || lenM < 3) continue;
        const inset = Math.min(0.7, lenM * 0.18) / lenM;
        const px = ax + ex * inset + nx * 0.012;
        const pz = az + ez * inset + nz * 0.012;
        const qx = bx - ex * inset + nx * 0.012;
        const qz = bz - ez * inset + nz * 0.012;
        for (let s = 0; s < storeys; s++) {
          const y0 = footY + (s + 0.36) * sh;
          const y1 = footY + (s + 0.78) * sh;
          sink.quadLin(px, y0, pz, qx, y0, qz, qx, y1, qz, px, y1, pz, nx, 0, nz, glass[0], glass[1], glass[2]);
        }
      }
    }

    // ---- roof
    const X = (k: number): number => coords[(o0 + (k % nOuter)) * 2] / S - 0.5;
    const Z = (k: number): number => coords[(o0 + (k % nOuter)) * 2 + 1] / S - 0.5;
    if (pitch === 1) {
      const k = turn;
      const hip = Math.min(shortM / 2, (Math.hypot(X(k + 1) - X(k), Z(k + 1) - Z(k)) * mpt) * 0.3) / mpt;
      const m0x = (X(k) + X(k + 3)) / 2;
      const m0z = (Z(k) + Z(k + 3)) / 2;
      const m1x = (X(k + 1) + X(k + 2)) / 2;
      const m1z = (Z(k + 1) + Z(k + 2)) / 2;
      const dl = Math.hypot(m1x - m0x, m1z - m0z) || 1;
      const ux = ((m1x - m0x) / dl) * hip;
      const uz = ((m1z - m0z) / dl) * hip;
      const rax = m0x + ux;
      const raz = m0z + uz;
      const rbx = m1x - ux;
      const rbz = m1z - uz;
      tri(sink, X(k), eaveY, Z(k), X(k + 1), eaveY, Z(k + 1), rbx, roofY, rbz, roofCol);
      tri(sink, X(k), eaveY, Z(k), rbx, roofY, rbz, rax, roofY, raz, roofCol);
      tri(sink, X(k + 2), eaveY, Z(k + 2), X(k + 3), eaveY, Z(k + 3), rax, roofY, raz, roofCol);
      tri(sink, X(k + 2), eaveY, Z(k + 2), rax, roofY, raz, rbx, roofY, rbz, roofCol);
      tri(sink, X(k + 1), eaveY, Z(k + 1), X(k + 2), eaveY, Z(k + 2), rbx, roofY, rbz, roofCol);
      tri(sink, X(k + 3), eaveY, Z(k + 3), X(k), eaveY, Z(k), rax, roofY, raz, roofCol);
      return;
    }
    if (pitch === 2) {
      const cx = mx - 0.5;
      const cz = my - 0.5;
      for (let k = 0; k < nOuter; k++) tri(sink, X(k), eaveY, Z(k), X(k + 1), eaveY, Z(k + 1), cx, roofY, cz, roofCol);
      return;
    }
    const contour: THREE.Vector2[] = [];
    for (let v = o0; v < o1; v++) contour.push(new THREE.Vector2(coords[v * 2] / S - 0.5, coords[v * 2 + 1] / S - 0.5));
    const holeRings: THREE.Vector2[][] = [];
    for (let r = r0 + 1; r < r1; r++) {
      const ring: THREE.Vector2[] = [];
      for (let v = ringStart[r]; v < ringStart[r + 1]; v++) ring.push(new THREE.Vector2(coords[v * 2] / S - 0.5, coords[v * 2 + 1] / S - 0.5));
      if (ring.length >= 3) holeRings.push(ring);
    }
    const all = contour.concat(...holeRings);
    let faces: number[][] = [];
    try {
      faces = THREE.ShapeUtils.triangulateShape(contour, holeRings);
    } catch {
      faces = [];
    }
    let units = monument || squash !== 1 ? 0 : Math.min(5, Math.floor(areaM / 500));
    for (let k = 0; k < faces.length; k++) {
      const f = faces[k];
      const a = all[f[0]];
      const b = all[f[1]];
      const c = all[f[2]];
      if (!a || !b || !c) continue;
      sink.quadLin(a.x, roofY, a.y, b.x, roofY, b.y, c.x, roofY, c.y, c.x, roofY, c.y, 0, 1, 0, roofCol[0], roofCol[1], roofCol[2]);
      // big flat roofs carry plant: a box in the middle of a roomy triangle
      const tArea = (Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2) * mpt * mpt;
      if (units > 0 && tArea > 60 && hash(k + p * 31, f[0]) < 0.5) {
        units--;
        const ux = (a.x + b.x + c.x) / 3;
        const uz = (a.y + b.y + c.y) / 3;
        const hw = 1.4 / mpt;
        const uy = roofY + 1.3 / mpt;
        const col = PLANT;
        sink.quadLin(ux - hw, uy, uz - hw, ux + hw, uy, uz - hw, ux + hw, uy, uz + hw, ux - hw, uy, uz + hw, 0, 1, 0, col[0], col[1], col[2]);
        sink.quadLin(ux - hw, roofY, uz + hw, ux + hw, roofY, uz + hw, ux + hw, uy, uz + hw, ux - hw, uy, uz + hw, 0, 0, 1, col[0], col[1], col[2]);
        sink.quadLin(ux - hw, roofY, uz - hw, ux + hw, roofY, uz - hw, ux + hw, uy, uz - hw, ux - hw, uy, uz - hw, 0, 0, -1, col[0], col[1], col[2]);
        sink.quadLin(ux + hw, roofY, uz - hw, ux + hw, roofY, uz + hw, ux + hw, uy, uz + hw, ux + hw, uy, uz - hw, 1, 0, 0, col[0], col[1], col[2]);
        sink.quadLin(ux - hw, roofY, uz - hw, ux - hw, roofY, uz + hw, ux - hw, uy, uz + hw, ux - hw, uy, uz - hw, -1, 0, 0, col[0], col[1], col[2]);
      }
    }
  }

  return {
    hasRoads: roadWidth.length > 0,
    chunkTops, chunkReach,
    covers: (i) => covered[i] === 1,
    build(sink, cx, cy, cleared) {
      const ci = cy * chunksX + cx;
      const tx0 = cx * CHUNK;
      const ty0 = cy * CHUNK;
      const tx1 = Math.min(W, tx0 + CHUNK);
      const ty1 = Math.min(H, ty0 + CHUNK);
      const segs = segsOf[ci];
      for (let k = 0; k < segs.length; k += 2) {
        const l = segs[k];
        const v = segs[k + 1];
        const style = ROADS[roadKind[l]] ?? ROADS[0];
        const widthM = roadWidth[l] / 10;
        const hw = Math.max(0.04, widthM / 2 / mpt);
        const x0 = roadCoords[v * 2] / S;
        const y0 = roadCoords[v * 2 + 1] / S;
        const x1 = roadCoords[v * 2 + 2] / S;
        const y1 = roadCoords[v * 2 + 3] / S;
        if (style.under && (widthM >= 5 || roadKind[l] === 4)) ribbon(sink, x0, y0, x1, y1, hw + style.under.extra / mpt, style.under.col, UNDER_Y, tx0, ty0, tx1, ty1);
        ribbon(sink, x0, y0, x1, y1, hw, style.col, style.y, tx0, ty0, tx1, ty1);
      }
      for (const p of partsOf[ci]) building(sink, p, cleared);
    },
  };
}

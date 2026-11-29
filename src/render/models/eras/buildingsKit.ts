// Shared parts for the industrial-to-stellar structures and vehicles. All coordinates are voxel units
// (1/16 tile), x/z relative to the tile centre (-8..8), y from the ground.
import type { VoxelBuilder } from '../builder';
import { hash3 } from '../builder';
import type { Gen } from '../kit';
import { disc } from '../shapes';

export type EraStructKind =
  | 'house' | 'farm' | 'pasture' | 'lumber_camp' | 'mine' | 'dock' | 'market' | 'workshop' | 'granary'
  | 'shrine' | 'temple' | 'palace' | 'fort' | 'barracks' | 'library' | 'monument' | 'tomb' | 'tower'
  | 'holy_site' | 'ruin' | 'banner';
export type EraVehicleKind = 'settler' | 'caravan' | 'missionary' | 'refugee' | 'pilgrim' | 'ship';
/** One age's complete structure set (the type makes a missing kind a compile error). */
export type EraSet = Record<EraStructKind, Gen>;
export type VehicleSet = Record<EraVehicleKind, Gen>;

export const GOLD = 0xe8bc48, WATER = 0x4a8ed0, FOAM = 0xd8eefc, SKIN = 0xe0b48c, DARK = 0x15161a;
export const SOIL = 0x6b4a2c, LEAF = 0x4c9a3c, LEAF2 = 0x6cb84c, TRUNK = 0x6b4426;

// ------------------------------------------------------------------------------------------------
// Boxes with decorated faces
// ------------------------------------------------------------------------------------------------

export interface Rect { x: number; z: number; w: number; d: number }
export type Side = 'pz' | 'nz' | 'px' | 'nx';
const SIDES: Side[] = ['pz', 'nz', 'px', 'nx'];

/** A box from its min corner that returns its footprint, ready for the face helpers. */
export function block(
  b: VoxelBuilder, x: number, y: number, z: number, w: number, h: number, d: number, col: number, tint = 0,
): Rect {
  b.box(x, y, z, w, h, d, col, tint);
  return { x, z, w, d };
}

const sideLen = (r: Rect, s: Side): number => (s === 'pz' || s === 'nz' ? r.w : r.d);

/**
 * Flat quad on one wall of a rect. `u` runs along the wall from its min x/z, `v` is the height.
 * Overlapping quads must use different `layer`s or they z-fight.
 */
export function onFace(
  b: VoxelBuilder, r: Rect, s: Side, u: number, v: number, w: number, h: number, col: number, tint = 0, layer = 0,
): void {
  const o = layer * 0.06;
  const plane = s === 'pz' ? r.z + r.d + o : s === 'nz' ? r.z - o : s === 'px' ? r.x + r.w + o : r.x - o;
  const base = s === 'pz' || s === 'nz' ? r.x : r.z;
  b.decal(s, plane, base + u, v, w, h, col, tint);
}

/** Horizontal strip on all four walls. */
export function ribbon(b: VoxelBuilder, r: Rect, v: number, h: number, col: number, tint = 0, inset = 0, layer = 0): void {
  for (const s of SIDES) onFace(b, r, s, inset, v, sideLen(r, s) - 2 * inset, h, col, tint, layer);
}

/** `n` horizontal strips on all walls, `step` voxels apart. */
export function ribbons(
  b: VoxelBuilder, r: Rect, v: number, n: number, step: number, h: number, col: number, inset = 0, tint = 0, layer = 0,
): void {
  for (let i = 0; i < n; i++) ribbon(b, r, v + i * step, h, col, tint, inset, layer);
}

/** Vertical strips on all walls, evenly spaced about `every` voxels apart. */
export function fins(
  b: VoxelBuilder, r: Rect, v: number, h: number, col: number, every = 3, tint = 0, layer = 1, fw = 1,
): void {
  for (const s of SIDES) {
    const len = sideLen(r, s);
    const n = Math.max(1, Math.round(len / every) - 1);
    for (let i = 1; i <= n; i++) onFace(b, r, s, Math.round((i * len) / (n + 1) - fw / 2), v, fw, h, col, tint, layer);
  }
}

/** Individual windows in rows on all walls; some are lit (chosen deterministically). */
export function panes(
  b: VoxelBuilder, r: Rect, v: number, rows: number, step: number, col: number,
  o: { h?: number; w?: number; gap?: number; lit?: number; share?: number; layer?: number } = {},
): void {
  const ww = o.w ?? 1, hh = o.h ?? 2, gap = o.gap ?? 3, share = o.share ?? 0.22;
  for (let si = 0; si < 4; si++) {
    const s = SIDES[si];
    const len = sideLen(r, s);
    const n = Math.max(1, Math.floor((len - 1) / gap));
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < n; i++) {
        const u = Math.round(((i + 0.5) * len) / n - ww / 2);
        const lit = o.lit !== undefined && hash3(u + r.x * 31, row + r.z * 17, si, rows) < share;
        onFace(b, r, s, u, v + row * step, ww, hh, lit ? o.lit! : col, 0, o.layer ?? 0);
      }
    }
  }
}

/** Door centred on the +z wall. */
export function door(b: VoxelBuilder, r: Rect, col: number, w = 2, h = 3, v = 0, tint = 0, layer = 2): void {
  onFace(b, r, 'pz', Math.floor((r.w - w) / 2), v, w, h, col, tint, layer);
}

/** Flat paint on the ground (or on a roof at height y). */
export function paint(b: VoxelBuilder, x: number, z: number, w: number, d: number, col: number, y = 0, tint = 0): void {
  b.decal('py', y, x, z, w, d, col, tint);
}

// ------------------------------------------------------------------------------------------------
// Round things
// ------------------------------------------------------------------------------------------------

/** Octagonal ring (annulus) of outer radius r and wall thickness t. */
export function ring(
  b: VoxelBuilder, cx: number, y: number, cz: number, r: number, h: number, col: number, tint = 0, t = 1,
): void {
  if (r <= 2) {
    disc(b, cx, y, cz, r, h, col, tint);
    return;
  }
  const c = Math.max(1, Math.floor(r * 0.4));
  const m = r - c;
  b.box(cx - m, y, cz - r, 2 * m, h, t, col, tint);
  b.box(cx - m, y, cz + r - t, 2 * m, h, t, col, tint);
  b.box(cx - r, y, cz - m, t, h, 2 * m, col, tint);
  b.box(cx + r - t, y, cz - m, t, h, 2 * m, col, tint);
  for (let k = 0; k < c; k++) {
    const tt = Math.max(1, Math.min(t, c - k));
    b.box(cx + m + k, y, cz - r + k, 1, h, tt, col, tint);
    b.box(cx - m - k - 1, y, cz - r + k, 1, h, tt, col, tint);
    b.box(cx + m + k, y, cz + r - k - tt, 1, h, tt, col, tint);
    b.box(cx - m - k - 1, y, cz + r - k - tt, 1, h, tt, col, tint);
  }
}

/** Upright square-cornered ring in the XY plane (portals, wheels). `rad` is the outer radius. */
export function hoop(
  b: VoxelBuilder, cx: number, cy: number, z: number, rad: number, depth: number, col: number, tint = 0,
): void {
  const c = Math.max(1, Math.floor(rad * 0.45));
  const m = rad - c;
  b.box(cx - m, cy - rad, z, 2 * m, 1, depth, col, tint);
  b.box(cx - m, cy + rad - 1, z, 2 * m, 1, depth, col, tint);
  b.box(cx - rad, cy - m, z, 1, 2 * m, depth, col, tint);
  b.box(cx + rad - 1, cy - m, z, 1, 2 * m, depth, col, tint);
  for (let k = 0; k < c - 1; k++) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const x = sx > 0 ? cx + m + k : cx - m - k - 1;
        const y = sy > 0 ? cy + rad - 2 - k : cy - rad + 1 + k;
        b.box(x, y, z, 1, 1, depth, col, tint);
      }
    }
  }
}

/** Rounded vertical profile: one octagon slab per entry of `radii`, each `h` tall. Returns top y. */
export function profile(
  b: VoxelBuilder, cx: number, y: number, cz: number, radii: number[], h: number,
  col: number | ((i: number) => number), tint: number | ((i: number) => number) = 0,
): number {
  radii.forEach((r, i) => {
    disc(b, cx, y + i * h, cz, r, h, typeof col === 'function' ? col(i) : col, typeof tint === 'function' ? tint(i) : tint);
  });
  return y + radii.length * h;
}

/** Diamond-shaped crystal centred on (cx, cz), bottom at y; `lh` stretches it upward. Returns top y. */
export function crystal(
  b: VoxelBuilder, cx: number, y: number, cz: number, r: number, col: number, tint = 0, coreCol = col, lh = 1,
): number {
  let yy = y;
  for (let i = 1; i <= r; i++) { b.box(cx - i, yy, cz - i, 2 * i, lh, 2 * i, col, tint); yy += lh; }
  b.box(cx - r, yy, cz - r, 2 * r, 1, 2 * r, coreCol, 0); yy++;
  for (let i = r; i >= 1; i--) { b.box(cx - i, yy, cz - i, 2 * i, lh, 2 * i, col, tint); yy += lh; }
  return yy;
}

// ------------------------------------------------------------------------------------------------
// Props
// ------------------------------------------------------------------------------------------------

/** 3x3 garden tree with its min corner at (x, z). */
export function tree(b: VoxelBuilder, x: number, z: number, y = 0, col = LEAF): void {
  b.box(x + 1, y, z + 1, 1, 2, 1, TRUNK);
  b.box(x, y + 2, z, 3, 2, 3, col);
  b.box(x + 1, y + 4, z + 1, 1, 1, 1, LEAF2);
}

/** Smoke puffs drifting up and toward +x. */
export function smoke(b: VoxelBuilder, x: number, y: number, z: number, n = 2, col = 0xb4b0aa): void {
  b.box(x, y + 1, z, 2, 1, 2, col);
  if (n > 1) b.box(x + 1, y + 3, z - 1, 3, 2, 3, 0xc6c3be);
  if (n > 2) b.box(x + 3, y + 6, z - 1, 3, 2, 2, 0xd8d6d2);
}

/** Industrial smokestack, w x w, with a dark rim and a pale band. Returns top y. */
export function stack(
  b: VoxelBuilder, x: number, y: number, z: number, w: number, h: number, col: number, band: number, rim = 0x2e2a28,
  puffs = 0, bandTint = 0,
): number {
  b.box(x, y, z, w, h - 3, w, col);
  b.box(x, y + h - 3, z, w, 1, w, band, bandTint);
  b.box(x, y + h - 2, z, w, 1, w, col);
  b.box(x, y + h - 1, z, w, 1, w, rim);
  paint(b, x, z, w, w, 0x121010, y + h);
  if (puffs) smoke(b, x, y + h, z, puffs);
  return y + h;
}

/** Thin mast with a bright beacon on top. Returns top y. */
export function mast(b: VoxelBuilder, x: number, y: number, z: number, h: number, col = 0x8a9098, tip = 0xff4030): number {
  b.box(x, y, z, 1, h, 1, col);
  b.box(x, y + h, z, 1, 1, 1, tip);
  return y + h + 1;
}

/** Car facing +x: 5 long, 3 wide. */
export function car(b: VoxelBuilder, x: number, z: number, col: number, y = 0, tint = 0, glass = 0x35506a): void {
  b.box(x, y, z, 1, 1, 3, 0x1c1c22);
  b.box(x + 3, y, z, 1, 1, 3, 0x1c1c22);
  b.box(x, y + 1, z, 5, 1, 3, col, tint);
  b.box(x + 1, y + 2, z, 2, 1, 3, glass);
  paint(b, x + 1, z, 2, 3, col, y + 3, tint);
}

/** Ground lattice: four corner legs tapering inwards with cross braces. Returns top y. */
export function lattice(
  b: VoxelBuilder, cx: number, y: number, cz: number, half: number, h: number, col: number, brace = col, taper = true,
): number {
  const segs = Math.max(1, Math.round(h / 4));
  const sh = h / segs;
  let yy = y;
  for (let i = 0; i < segs; i++) {
    const hh = Math.max(1, Math.round(taper ? half * (1 - (i / segs) * 0.65) : half));
    const y1 = y + Math.round((i + 1) * sh);
    for (const [px, pz] of [[cx - hh, cz - hh], [cx + hh - 1, cz - hh], [cx - hh, cz + hh - 1], [cx + hh - 1, cz + hh - 1]]) {
      b.box(px, yy, pz, 1, y1 - yy, 1, col);
    }
    if (hh > 1) ring(b, cx, y1 - 1, cz, hh, 1, brace);
    yy = y1;
  }
  return yy;
}

/** Solar array tilted toward +z: `rows` stepped strips, each 2 deep. */
export function solar(
  b: VoxelBuilder, x: number, y: number, z: number, w: number, rows: number, col = 0x1d3274, line = 0x6c8cd8,
): void {
  for (let i = 0; i < rows; i++) {
    const zz = z + (rows - 1 - i) * 2;
    b.box(x, y + i, zz, w, 1, 2, col);
    paint(b, x, zz, w, 0.5, line, y + i + 1);
  }
}

/** Patch of water with ripples (dock tiles sit on the coast). */
export function waterPatch(b: VoxelBuilder, x: number, z: number, w: number, d: number): void {
  paint(b, x, z, w, d, WATER);
  for (let k = 1; k < d - 1; k += 4) paint(b, x + 1 + (k & 1), z + k, 2, 1, 0x8ec4f0, 0.05);
}

/** Cargo container, 2 tall. */
export function container(b: VoxelBuilder, x: number, y: number, z: number, col: number, w = 4, d = 2, tint = 0): void {
  b.box(x, y, z, w, 2, d, col, tint);
}

/** Rows of crops on a soil bed. */
export function field(b: VoxelBuilder, x: number, z: number, w: number, d: number, c1: number, c2: number, soil = SOIL): void {
  paint(b, x, z, w, d, soil);
  for (let i = 0; i * 2 + 1 < d; i++) b.box(x, 0, z + i * 2, w, 1, 1, i % 2 ? c2 : c1);
}

export const CROPS: [number, number][] = [[0xe0bc4a, 0xc79a30], [0x68b848, 0x4a983a], [0xb85a8a, 0x944470]];
export const FLEECE = [0xf2efe6, 0xe8dcc0, 0xcfc8bc];

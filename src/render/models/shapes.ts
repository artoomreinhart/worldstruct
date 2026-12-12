// Reusable voxel shape helpers built on VoxelBuilder. All coordinates in voxel units (1/16 tile),
// x/z relative to the tile centre, y from the ground.

import { VoxelBuilder } from './builder';

export interface RoofOpts {
  rise?: number; // height of each layer
  inset?: number; // inset per layer per side
  ridgeX?: boolean; // ridge along X (slopes face +-Z); default: along the longer side
  ridgeCol?: number;
  tint?: number;
  ridgeTint?: number;
}

/** Gabled roof from stacked, shrinking boxes. Returns the top y. */
export function gable(
  b: VoxelBuilder, x0: number, y0: number, z0: number, w: number, d: number, col: number, o: RoofOpts = {},
): number {
  const rise = o.rise ?? 1, ins = o.inset ?? 1, tint = o.tint ?? 0;
  const ridgeX = o.ridgeX ?? w >= d;
  let y = y0;
  for (let i = 0; i < 40; i++) {
    const span = (ridgeX ? d : w) - 2 * ins * i;
    if (span <= 0) break;
    const last = span <= 2 * ins;
    const c = last && o.ridgeCol !== undefined ? o.ridgeCol : col;
    const t = last && o.ridgeTint !== undefined ? o.ridgeTint : tint;
    if (ridgeX) b.box(x0, y, z0 + ins * i, w, rise, span, c, t);
    else b.box(x0 + ins * i, y, z0, span, rise, d, c, t);
    y += rise;
    if (last) break;
  }
  return y;
}

/** Hipped / pyramid roof (shrinks on both axes). Returns top y. */
export function hip(
  b: VoxelBuilder, x0: number, y0: number, z0: number, w: number, d: number, col: number,
  o: { rise?: number; inset?: number; tint?: number; capCol?: number; capTint?: number } = {},
): number {
  const rise = o.rise ?? 1, ins = o.inset ?? 1, tint = o.tint ?? 0;
  let y = y0;
  for (let i = 0; i < 40; i++) {
    const ww = w - 2 * ins * i, dd = d - 2 * ins * i;
    if (ww <= 0 || dd <= 0) break;
    const last = ww <= 2 * ins || dd <= 2 * ins;
    b.box(x0 + ins * i, y, z0 + ins * i, ww, rise, dd, last && o.capCol !== undefined ? o.capCol : col, last && o.capTint !== undefined ? o.capTint : tint);
    y += rise;
    if (last) break;
  }
  return y;
}

/** One horizontal octagon-ish slab of radius r centred on (cx, cz). */
export function disc(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, h: number, col: number, tint = 0): void {
  if (r <= 0) return;
  if (r <= 1) {
    b.box(cx - 1, y, cz - 1, 2, h, 2, col, tint);
    return;
  }
  const c = r >= 6 ? 2 : 1;
  const m = r - c;
  b.box(cx - m, y, cz - r, 2 * m, h, 2 * r, col, tint);
  b.box(cx - r, y, cz - m, c, h, 2 * m, col, tint);
  b.box(cx + m, y, cz - m, c, h, 2 * m, col, tint);
}

/** Cylinder from stacked disc (single slab). */
export function cyl(b: VoxelBuilder, cx: number, y: number, cz: number, r: number, h: number, col: number, tint = 0): void {
  disc(b, cx, y, cz, r, h, col, tint);
}

/** Hemisphere dome of radius r. Returns top y. */
export function dome(b: VoxelBuilder, cx: number, y0: number, cz: number, r: number, col: number, tint = 0, pointed = false): number {
  let y = y0;
  let k = 0;
  while (k < r) {
    const rad = Math.max(1, Math.round(Math.sqrt(r * r - k * k * (pointed ? 0.6 : 1) * 1)));
    let h = 1;
    while (k + h < r && Math.max(1, Math.round(Math.sqrt(r * r - (k + h) * (k + h)))) === rad) h++;
    disc(b, cx, y, cz, rad, h, col, tint);
    y += h;
    k += h;
  }
  return y;
}

/** Cone/spire: radius r0 down to 1 over h layers. Returns top y. */
export function cone(b: VoxelBuilder, cx: number, y0: number, cz: number, r0: number, h: number, col: number, tint = 0, rStep = 0): number {
  let y = y0;
  const layers = Math.max(1, h);
  let prev = -1, run = 0, runY = y0;
  for (let i = 0; i < layers; i++) {
    const r = Math.max(1, Math.round(r0 * (1 - i / layers)));
    if (r === prev) {
      run++;
    } else {
      if (prev > 0) disc(b, cx, runY, cz, prev, run, col, tint);
      prev = r; run = 1; runY = y0 + i;
    }
  }
  if (prev > 0) disc(b, cx, runY, cz, prev, run, col, tint);
  y = y0 + layers;
  void rStep;
  return y;
}

/** Square stepped pyramid. Returns top y. */
export function steppedPyramid(
  b: VoxelBuilder, cx: number, y0: number, cz: number, w: number, d: number, steps: number, stepH: number, inset: number,
  col: number, col2?: number, tint = 0,
): number {
  let y = y0;
  for (let i = 0; i < steps; i++) {
    const ww = w - 2 * inset * i, dd = d - 2 * inset * i;
    if (ww <= 0 || dd <= 0) break;
    b.box(Math.round(cx - ww / 2), y, Math.round(cz - dd / 2), ww, stepH, dd, i % 2 && col2 !== undefined ? col2 : col, tint);
    y += stepH;
  }
  return y;
}

/** Row of crenellations (2-wide merlons every 4 voxels) around a rectangular wall top. */
export function crenels(b: VoxelBuilder, x0: number, y: number, z0: number, w: number, d: number, col: number, tint = 0, h = 1): void {
  for (let x = x0; x < x0 + w; x += 4) {
    const ww = Math.min(2, x0 + w - x);
    b.box(x, y, z0, ww, h, 1, col, tint);
    b.box(x, y, z0 + d - 1, ww, h, 1, col, tint);
  }
  b.box(x0 + w - 1, y, z0, 1, h, 1, col, tint);
  for (let z = z0 + 2; z < z0 + d - 2; z += 4) {
    const dd = Math.min(2, z0 + d - 2 - z);
    b.box(x0, y, z, 1, h, dd, col, tint);
    b.box(x0 + w - 1, y, z, 1, h, dd, col, tint);
  }
}

/** Fence: rails + posts along a rectangle. */
export function fenceRect(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, col: number, post = 0x5a3d26, h = 2, y = 0): void {
  b.box(x0, y + h - 1, z0, w, 1, 1, col);
  b.box(x0, y + h - 1, z0 + d - 1, w, 1, 1, col);
  b.box(x0, y + h - 1, z0 + 1, 1, 1, d - 2, col);
  b.box(x0 + w - 1, y + h - 1, z0 + 1, 1, 1, d - 2, col);
  const p = (x: number, z: number) => b.box(x, y, z, 1, h + 1, 1, post);
  p(x0, z0); p(x0 + w - 1, z0); p(x0, z0 + d - 1); p(x0 + w - 1, z0 + d - 1);
  p(x0 + Math.floor(w / 2), z0); p(x0 + Math.floor(w / 2), z0 + d - 1);
  p(x0, z0 + Math.floor(d / 2)); p(x0 + w - 1, z0 + Math.floor(d / 2));
}

/** Palisade: low log wall with taller stakes every 3 voxels. Gate gap on the +z side. */
export function palisadeRect(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, col: number, gap = 4, y = 0, tint = 0, post = 0): void {
  const pc = post || col;
  const gx = x0 + Math.floor((w - gap) / 2);
  b.box(x0, y, z0, w, h - 1, 1, col, tint);
  b.box(x0, y, z0 + 1, 1, h - 1, d - 2, col, tint);
  b.box(x0 + w - 1, y, z0 + 1, 1, h - 1, d - 2, col, tint);
  if (gap > 0) {
    b.box(x0 + 1, y, z0 + d - 1, gx - x0 - 1, h - 1, 1, col, tint);
    b.box(gx + gap, y, z0 + d - 1, x0 + w - 1 - gx - gap, h - 1, 1, col, tint);
  } else b.box(x0 + 1, y, z0 + d - 1, w - 2, h - 1, 1, col, tint);
  let i = 0;
  const stake = (x: number, z: number) => { b.box(x, y, z, 1, h + 1 + (i++ % 2), 1, pc, tint); };
  for (let x = x0; x < x0 + w; x += 3) { stake(x, z0); if (gap === 0 || x < gx - 1 || x > gx + gap) stake(x, z0 + d - 1); }
  for (let z = z0 + 3; z < z0 + d - 1; z += 3) { stake(x0, z); stake(x0 + w - 1, z); }
  stake(x0 + w - 1, z0); stake(x0 + w - 1, z0 + d - 1); stake(x0, z0 + d - 1);
  if (gap > 0) { b.box(gx - 1, y, z0 + d - 1, 1, h + 2, 1, pc, tint); b.box(gx + gap, y, z0 + d - 1, 1, h + 2, 1, pc, tint); }
}

/** Solid wall ring (4 boxes). */
export function wallRing(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, t: number, col: number, tint = 0): void {
  b.box(x0, y, z0, w, h, t, col, tint);
  b.box(x0, y, z0 + d - t, w, h, t, col, tint);
  b.box(x0, y, z0 + t, t, h, d - 2 * t, col, tint);
  b.box(x0 + w - t, y, z0 + t, t, h, d - 2 * t, col, tint);
}

/** Wide steps up to a platform (stairs rising toward -z, i.e. entrance on +z side). */
export function stairsPz(b: VoxelBuilder, x0: number, z0: number, w: number, steps: number, col: number, y = 0): void {
  for (let i = 0; i < steps; i++) b.box(x0, y, z0 + (steps - 1 - i) * 1 + 0, w, i + 1, steps - i, col);
}

/** Pole with a tinted pennant. */
export function flag(b: VoxelBuilder, x: number, y: number, z: number, poleH: number, tintCol = 0xcc3333, wide = 3, high = 2, pole = 0x5a3d26, tint = 1): number {
  b.box(x, y, z, 1, poleH, 1, pole);
  b.box(x + 1, y + poleH - high, z, wide, high, 1, tintCol, tint);
  return y + poleH;
}

/** Simple door decal on +z face. */
export function doorPz(b: VoxelBuilder, x: number, z: number, y: number, w: number, h: number, col: number): void {
  b.decal('pz', z, x, y, w, h, col);
}

/** Window decals (dark with light sill) on all four faces of a box wall. */
export function windows(
  b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, col: number,
  o: { h?: number; step?: number; skipDoor?: boolean; frame?: number } = {},
): void {
  const h = o.h ?? 2, step = o.step ?? 5;
  function pane(side: 'px' | 'pz' | 'nx' | 'nz', plane: number, u: number): void {
    const out = side === 'pz' || side === 'px' ? 1 : -1;
    b.decal(side, plane, u, y, 2, h, col);
    if (h >= 1.5 && w >= 6 && d >= 6) {
      const glint = (u * 7 + 3 * y + (side === 'px' ? 1 : 0)) % 3 === 0 ? 0xffc06a : 0x8faebb;
      b.decal(side, plane + out * 0.07, u + 0.26, y + 0.28, 0.76, h - 0.55, glint);
      b.decal(side, plane + out * 0.06, u - 0.25, y - 0.4, 2.5, 0.4, o.frame ?? 0xc79866);
    }
  }
  const nx = Math.max(1, Math.floor((w - 1) / step));
  const nz = Math.max(1, Math.floor((d - 1) / step));
  for (let i = 0; i < nx; i++) {
    const u = x0 + Math.round(((i + 0.5) * w) / nx) - 1;
    if (!o.skipDoor || nx % 2 === 0 || i !== (nx - 1) / 2) pane('pz', z0 + d, u);
    pane('nz', z0, u);
  }
  for (let i = 0; i < nz; i++) {
    const u = z0 + Math.round(((i + 0.5) * d) / nz) - 1;
    pane('px', x0 + w, u);
    pane('nx', x0, u);
  }
}

/** Tiny chimney with dark cap. */
export function chimney(b: VoxelBuilder, x: number, y: number, z: number, h: number, col = 0x7a7a7a): void {
  b.box(x, y, z, 2, h, 2, col);
  b.box(x, y + h, z, 2, 1, 2, 0x333333);
  b.smokeAt(x + 1, y + h + 1, z + 1);
}

// ------------------------------------------------------------------------------------------------
// Tiny figures & animals (movers face +X)
// ------------------------------------------------------------------------------------------------

export interface PersonOpts {
  body: number; head?: number; hat?: number; bodyTint?: number; hatTint?: number; hatH?: number;
  legs?: number; tall?: number; wide?: number;
}

/** A tiny person (≈4 voxels). (x,z) = min corner of its 2x2 footprint. */
export function person(b: VoxelBuilder, x: number, z: number, o: PersonOpts, y = 0): void {
  const legs = o.legs ?? 0;
  if (legs) b.box(x, y, z, 2, legs, 2, 0x3a3030);
  const bh = o.tall ?? 2;
  b.box(x, y + legs, z, 2, bh, 2, o.body, o.bodyTint ?? 0);
  b.box(x, y + legs + bh, z, 2, 1, 2, o.head ?? 0xe0b48c);
  if (o.hat !== undefined) b.box(x, y + legs + bh + 1, z, 2, o.hatH ?? 1, 2, o.hat, o.hatTint ?? 0);
}

/** Spear: vertical shaft with a bright tip. */
export function spear(b: VoxelBuilder, x: number, z: number, y: number, h = 5): void {
  b.box(x, y, z, 1, h, 1, 0x7a5230);
  b.box(x, y + h, z, 1, 1, 1, 0xe6eaf0);
}

export interface BeastOpts {
  body: number; head?: number; legs?: number; len?: number; w?: number; h?: number; legH?: number;
  tail?: number; neck?: number; headLen?: number; ear?: number; tint?: number;
}

/** Quadruped facing +X. (x,z) = rear-left corner of the body. */
export function quadruped(b: VoxelBuilder, x: number, z: number, o: BeastOpts, y = 0): void {
  const len = o.len ?? 4, w = o.w ?? 2, h = o.h ?? 2, lh = o.legH ?? 1;
  const legC = o.legs ?? 0x3a2c22;
  // legs
  b.box(x, y, z, 1, lh, 1, legC);
  b.box(x + len - 1, y, z, 1, lh, 1, legC);
  if (w > 1) {
    b.box(x, y, z + w - 1, 1, lh, 1, legC);
    b.box(x + len - 1, y, z + w - 1, 1, lh, 1, legC);
  }
  b.box(x, y + lh, z, len, h, w, o.body, o.tint ?? 0);
  const hc = o.head ?? o.body;
  const nh = o.neck ?? 0;
  const hz = z + Math.floor((w - 1) / 2);
  if (nh > 0) b.box(x + len - 1, y + lh + h, hz, 1, nh, 1, o.body);
  b.box(x + len, y + lh + h - 1 + nh, hz, o.headLen ?? 1, 1 + (nh ? 0 : 0), 1, hc);
  if (o.ear) b.box(x + len, y + lh + h + nh, hz, 1, 1, 1, o.ear);
  if (o.tail !== undefined) b.box(x - 1, y + lh + h - 1, hz, 1, 1, 1, o.tail);
}

// ------------------------------------------------------------------------------------------------
// Decal helpers (flat quads on box walls)
// ------------------------------------------------------------------------------------------------

/** Horizontal band on all four faces of a box [x0,x0+w) x [z0,z0+d). */
export function bandAll(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, col: number, tint = 0): void {
  b.decal('pz', z0 + d, x0, y, w, h, col, tint);
  b.decal('nz', z0, x0, y, w, h, col, tint);
  b.decal('px', x0 + w, z0, y, d, h, col, tint);
  b.decal('nx', x0, z0, y, d, h, col, tint);
}

/** Vertical corner posts on all four faces. */
export function postsAll(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, col: number, pw = 1): void {
  for (const u of [x0, x0 + w - pw]) {
    b.decal('pz', z0 + d, u, y, pw, h, col);
    b.decal('nz', z0, u, y, pw, h, col);
  }
  for (const u of [z0, z0 + d - pw]) {
    b.decal('px', x0 + w, u, y, pw, h, col);
    b.decal('nx', x0, u, y, pw, h, col);
  }
}

/** Evenly spaced vertical strips (studs/planks) on all faces. */
export function stripsAll(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, col: number, every = 4): void {
  for (let u = x0 + every; u < x0 + w - 1; u += every) {
    b.decal('pz', z0 + d, u, y, 1, h, col);
    b.decal('nz', z0, u, y, 1, h, col);
  }
  for (let u = z0 + every; u < z0 + d - 1; u += every) {
    b.decal('px', x0 + w, u, y, 1, h, col);
    b.decal('nx', x0, u, y, 1, h, col);
  }
}

/** Front door (+z face) centred on the box: dark door with a lighter frame. */
export function frontDoor(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, y: number, h: number, col: number, dw = 2, frame?: number): void {
  const u = x0 + Math.floor((w - dw) / 2);
  if (frame !== undefined) b.decal('pz', z0 + d, u - 1, y, dw + 2, h + 1, frame);
  b.decal('pz', z0 + d + 0.09, u, y, dw, h, col);
}

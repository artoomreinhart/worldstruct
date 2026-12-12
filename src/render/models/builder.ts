// Voxel box builder: collects axis-aligned boxes (integer voxel units, default 1/16 tile) and emits a
// indexed BufferGeometry with position / normal / color / tint attributes.
// Origin = bottom-centre of the tile, +Y up. Faces hidden between touching boxes are skipped, bottom
// faces are never emitted (the camera always looks down). Flat "decals" (windows, beams, doors) are
// single quads laid just above a surface and cost 2 triangles each.

import * as THREE from 'three';
import { CompactQuads } from '../quads';

// Reused only during synchronous builds. The returned geometry owns compact copies of all buffers.
const faces = new CompactQuads();
let occupied = new Uint8Array(16384);
let tints = new Uint8Array(1024);

export type Face = 'px' | 'nx' | 'pz' | 'nz' | 'py';

interface Box {
  x: number; y: number; z: number; w: number; h: number; d: number;
  r: number; g: number; b: number; tint: number; f: number;
}
interface Decal {
  face: Face; plane: number; u: number; v: number; w: number; h: number;
  r: number; g: number; b: number; tint: number;
}

const tmpColor = new THREE.Color();

export function hash3(a: number, b: number, c: number, d = 0): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647) + Math.imul(d | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class VoxelBuilder {
  private boxes: Box[] = [];
  private decals: Decal[] = [];
  /** Bounding extents (units) for dev inspection. */
  maxY = 0;
  /** Vertical offset applied to everything added after it is set (for building on plinths). */
  oy = 0;
  private vent?: THREE.Vector3;

  /** Local origin of a visible chimney. Used by the close-range ambient layer. */
  smokeAt(x: number, y: number, z: number): void {
    this.vent = new THREE.Vector3(x, y + this.oy, z).multiplyScalar(1 / this.unit);
  }

  constructor(public readonly unit = 16, private readonly seed = 1) {}

  /** Box from its minimum corner (x0,y0,z0) with size (w,h,d) in voxel units. */
  box(x0: number, y0: number, z0: number, w: number, h: number, d: number, color: number, tint = 0): this {
    x0 = Math.round(x0); y0 = Math.round(y0) + this.oy; z0 = Math.round(z0);
    w = Math.round(w); h = Math.round(h); d = Math.round(d);
    if (w <= 0 || h <= 0 || d <= 0) return this;
    tmpColor.setHex(color);
    const n = this.boxes.length;
    const f = 1 + (hash3(x0, y0 * 7 + n, z0, this.seed) - 0.5) * 0.09;
    this.boxes.push({ x: x0, y: y0, z: z0, w, h, d, r: tmpColor.r, g: tmpColor.g, b: tmpColor.b, tint, f });
    if (y0 + h > this.maxY) this.maxY = y0 + h;
    return this;
  }

  /** Box centred on (cx, cz) horizontally; y0 is the bottom. */
  cbox(cx: number, y0: number, cz: number, w: number, h: number, d: number, color: number, tint = 0): this {
    return this.box(Math.round(cx - w / 2), y0, Math.round(cz - d / 2), w, h, d, color, tint);
  }

  /** Flat coloured quad on a surface. face px/nx: plane=x, u=z, v=y. pz/nz: plane=z, u=x, v=y. py: plane=y, u=x, v=z. */
  decal(face: Face, plane: number, u: number, v: number, w: number, h: number, color: number, tint = 0): this {
    tmpColor.setHex(color);
    if (face === 'py') plane += this.oy; else v += this.oy;
    this.decals.push({ face, plane, u, v, w, h, r: tmpColor.r, g: tmpColor.g, b: tmpColor.b, tint });
    return this;
  }

  get boxCount(): number {
    return this.boxes.length;
  }

  build(): THREE.BufferGeometry {
    // One empty voxel of padding lets the exposure tests look at all six neighbours.
    // A tiny contiguous grid avoids allocating and hashing thousands of coordinate keys per model.
    let x0 = 0, y0 = 0, z0 = 0, xmax = 0, ymax = 0, zmax = 0;
    for (const b of this.boxes) {
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); z0 = Math.min(z0, b.z);
      xmax = Math.max(xmax, b.x + b.w);
      ymax = Math.max(ymax, b.y + b.h);
      zmax = Math.max(zmax, b.z + b.d);
    }
    const row = xmax - x0 + 2, slice = row * (zmax - z0 + 2);
    const offset = 1 - x0 + (1 - z0) * row + (1 - y0) * slice;
    const size = slice * (ymax - y0 + 2);
    if (occupied.length < size) occupied = new Uint8Array(size);
    const occ = occupied;
    occ.fill(0, 0, size);
    const key = (x: number, y: number, z: number) => offset + x + z * row + y * slice;
    for (const b of this.boxes) {
      for (let y = b.y; y < b.y + b.h; y++) {
        for (let z = b.z; z < b.z + b.d; z++) {
          const first = key(b.x, y, z);
          occ.fill(1, first, first + b.w);
        }
      }
    }
    faces.reset();
    const capacity = (this.boxes.length * 5 + this.decals.length) * 4;
    if (tints.length < capacity) tints = new Uint8Array(capacity);
    const inv = 1 / this.unit;

    const quad = (
      ax: number, ay: number, az: number, bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
      nx: number, ny: number, nz: number, r: number, g: number, b: number, tint: number, off: number,
    ) => {
      const ox = nx * off, oy = ny * off, oz = nz * off;
      const start = faces.n * 4;
      tints.fill(Math.round(255 * tint), start, start + 4);
      faces.quadLin(
        ax * inv + ox, ay * inv + oy, az * inv + oz, bx * inv + ox, by * inv + oy, bz * inv + oz,
        cx * inv + ox, cy * inv + oy, cz * inv + oz, dx * inv + ox, dy * inv + oy, dz * inv + oz,
        nx, ny, nz, r, g, b,
      );
    };

    for (const bx of this.boxes) {
      const { x, y, z, w, h, d, tint } = bx;
      const x1 = x + w, y1 = y + h, z1 = z + d;
      const r = Math.min(1, bx.r * bx.f), g = Math.min(1, bx.g * bx.f), b = Math.min(1, bx.b * bx.f);
      // top
      let exposed = false;
      for (let zz = z; zz < z1 && !exposed; zz++) for (let xx = x; xx < x1; xx++) if (!occ[key(xx, y1, zz)]) { exposed = true; break; }
      if (exposed) quad(x, y1, z, x1, y1, z, x1, y1, z1, x, y1, z1, 0, 1, 0, r, g, b, tint, 0);
      // +x
      exposed = false;
      for (let yy = y; yy < y1 && !exposed; yy++) for (let zz = z; zz < z1; zz++) if (!occ[key(x1, yy, zz)]) { exposed = true; break; }
      if (exposed) quad(x1, y, z1, x1, y, z, x1, y1, z, x1, y1, z1, 1, 0, 0, r, g, b, tint, 0);
      // -x
      exposed = false;
      for (let yy = y; yy < y1 && !exposed; yy++) for (let zz = z; zz < z1; zz++) if (!occ[key(x - 1, yy, zz)]) { exposed = true; break; }
      if (exposed) quad(x, y, z, x, y, z1, x, y1, z1, x, y1, z, -1, 0, 0, r, g, b, tint, 0);
      // +z
      exposed = false;
      for (let yy = y; yy < y1 && !exposed; yy++) for (let xx = x; xx < x1; xx++) if (!occ[key(xx, yy, z1)]) { exposed = true; break; }
      if (exposed) quad(x, y, z1, x1, y, z1, x1, y1, z1, x, y1, z1, 0, 0, 1, r, g, b, tint, 0);
      // -z
      exposed = false;
      for (let yy = y; yy < y1 && !exposed; yy++) for (let xx = x; xx < x1; xx++) if (!occ[key(xx, yy, z - 1)]) { exposed = true; break; }
      if (exposed) quad(x1, y, z, x, y, z, x, y1, z, x1, y1, z, 0, 0, -1, r, g, b, tint, 0);
    }

    const eps = 0.004;
    for (const dc of this.decals) {
      const { plane: p, u, v, w, h } = dc;
      const { r, g, b, tint } = dc;
      switch (dc.face) {
        case 'px': quad(p, v, u + w, p, v, u, p, v + h, u, p, v + h, u + w, 1, 0, 0, r, g, b, tint, eps); break;
        case 'nx': quad(p, v, u, p, v, u + w, p, v + h, u + w, p, v + h, u, -1, 0, 0, r, g, b, tint, eps); break;
        case 'pz': quad(u, v, p, u + w, v, p, u + w, v + h, p, u, v + h, p, 0, 0, 1, r, g, b, tint, eps); break;
        case 'nz': quad(u + w, v, p, u, v, p, u, v + h, p, u + w, v + h, p, 0, 0, -1, r, g, b, tint, eps); break;
        case 'py': quad(u, p, v, u + w, p, v, u + w, p, v + h, u, p, v + h, 0, 1, 0, r, g, b, tint, eps); break;
      }
    }

    const geo = faces.toGeometry();
    if (!geo) throw new Error('Voxel model has no exposed faces');
    geo.setAttribute('tint', new THREE.BufferAttribute(tints.slice(0, faces.n * 4), 1, true));
    if (this.vent) geo.userData.vent = this.vent;
    geo.computeBoundingBox();
    return geo;
  }
}

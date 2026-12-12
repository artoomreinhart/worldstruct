import * as THREE from 'three';
import type { QuadSink } from './realplace';

/**
 * Quads as an indexed mesh with small attributes: shared by terrain, surveyed places and imported blocks.
 */
export class CompactQuads implements QuadSink {
  pos = new Float32Array(4096 * 12);
  nor = new Int8Array(4096 * 12);
  col = new Uint16Array(4096 * 12);
  flip = new Uint8Array(4096);
  n = 0; // quads
  reset(): void {
    this.n = 0;
  }
  quadLin(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number, r: number, g: number, b: number,
  ): void {
    if (this.n === this.flip.length) {
      const grow = <T extends Float32Array | Int8Array | Uint16Array | Uint8Array>(a: T): T => {
        const next = new (a.constructor as new (len: number) => T)(a.length * 2);
        next.set(a);
        return next;
      };
      this.pos = grow(this.pos);
      this.nor = grow(this.nor);
      this.col = grow(this.col);
      this.flip = grow(this.flip);
    }
    const o = this.n * 12;
    const P = this.pos;
    P[o] = ax; P[o + 1] = ay; P[o + 2] = az;
    P[o + 3] = bx; P[o + 4] = by; P[o + 5] = bz;
    P[o + 6] = cx; P[o + 7] = cy; P[o + 8] = cz;
    P[o + 9] = dx; P[o + 10] = dy; P[o + 11] = dz;
    const N = this.nor;
    const C = this.col;
    const qr = Math.min(65535, Math.round(r * 65535));
    const qg = Math.min(65535, Math.round(g * 65535));
    const qb = Math.min(65535, Math.round(b * 65535));
    for (let k = 0; k < 12; k += 3) {
      N[o + k] = Math.round(nx * 127);
      N[o + k + 1] = Math.round(ny * 127);
      N[o + k + 2] = Math.round(nz * 127);
      C[o + k] = qr;
      C[o + k + 1] = qg;
      C[o + k + 2] = qb;
    }
    // which way round the corners go, so the face looks along its normal
    const ex = bx - ax, ey = by - ay, ez = bz - az;
    const fx = cx - ax, fy = cy - ay, fz = cz - az;
    this.flip[this.n++] = (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz >= 0 ? 0 : 1;
  }
  toGeometry(): THREE.BufferGeometry | null {
    const n = this.n;
    if (!n) return null;
    const index = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
    for (let q = 0; q < n; q++) {
      const v = q * 4;
      const o = q * 6;
      if (this.flip[q]) {
        index[o] = v; index[o + 1] = v + 2; index[o + 2] = v + 1;
        index[o + 3] = v; index[o + 4] = v + 3; index[o + 5] = v + 2;
      } else {
        index[o] = v; index[o + 1] = v + 1; index[o + 2] = v + 2;
        index[o + 3] = v; index[o + 4] = v + 2; index[o + 5] = v + 3;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 12), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 12), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.slice(0, n * 12), 3, true));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    return g;
  }
}

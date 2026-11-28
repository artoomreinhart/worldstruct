// Pooled voxel particle system: ONE InstancedMesh of unit cubes drawn with an unlit material.
// Two kinds of cubes share the instance buffer:
//  - stateful particles (velocity, gravity, drag, lifetime, size/colour over life), pooled with swap-remove
//  - immediate cubes drawn every frame by effect code (rings, bolts, beams, funnels, clouds)

import * as THREE from 'three';

export const CAP = 4000;
const IMM_RESERVE = 700;
export const P_CAP = CAP - IMM_RESERVE;

const colCache = new Map<number, [number, number, number]>();
const tc = new THREE.Color();
/** Hex (sRGB) -> working-space rgb triple (cached). */
export function lin(hex: number): [number, number, number] {
  let c = colCache.get(hex);
  if (!c) {
    tc.setHex(hex);
    c = [tc.r, tc.g, tc.b];
    colCache.set(hex, c);
  }
  return c;
}

export interface PSpec {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number;
  /** size at birth / death (tile units); with mode 1 the size peaks at s1 in the middle of the life. */
  s0: number; s1?: number;
  c0: number; c1?: number;
  g?: number; drag?: number;
  /** vertical stretch (streaks) */
  ay?: number;
  /** seconds before the particle appears */
  delay?: number;
  /** 0 = linear s0->s1, 1 = bell (s0 -> s1 -> s0) */
  mode?: number;
  /** floor height: particles stop/bounce there */
  flr?: number;
  bounce?: number;
}

export class ParticleSystem {
  readonly mesh: THREE.InstancedMesh;
  n = 0; // alive particles
  private imm = 0; // immediate cubes this frame
  private total = 0;
  private x = new Float32Array(P_CAP); private y = new Float32Array(P_CAP); private z = new Float32Array(P_CAP);
  private vx = new Float32Array(P_CAP); private vy = new Float32Array(P_CAP); private vz = new Float32Array(P_CAP);
  private age = new Float32Array(P_CAP); private life = new Float32Array(P_CAP);
  private s0 = new Float32Array(P_CAP); private s1 = new Float32Array(P_CAP);
  private ay = new Float32Array(P_CAP); private g = new Float32Array(P_CAP); private drag = new Float32Array(P_CAP);
  private c0 = new Float32Array(P_CAP * 3); private c1 = new Float32Array(P_CAP * 3);
  private mode = new Uint8Array(P_CAP); private flr = new Float32Array(P_CAP); private bounce = new Float32Array(P_CAP);
  private mat: Float32Array;
  private col: Float32Array;
  private geo: THREE.BoxGeometry;
  private material: THREE.MeshBasicMaterial;

  constructor() {
    this.geo = new THREE.BoxGeometry(1, 1, 1);
    this.material = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(this.geo, this.material, CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.name = 'effects-voxels';
    this.mat = this.mesh.instanceMatrix.array as Float32Array;
    this.col = this.mesh.instanceColor!.array as Float32Array;
  }

  get full(): boolean {
    return this.n >= P_CAP;
  }
  /** Fraction of the particle pool in use. */
  get load(): number {
    return this.n / P_CAP;
  }

  add(p: PSpec): void {
    if (this.n >= P_CAP) return;
    const i = this.n++;
    this.x[i] = p.x; this.y[i] = p.y; this.z[i] = p.z;
    this.vx[i] = p.vx ?? 0; this.vy[i] = p.vy ?? 0; this.vz[i] = p.vz ?? 0;
    this.age[i] = -(p.delay ?? 0);
    this.life[i] = Math.max(0.01, p.life);
    this.s0[i] = p.s0; this.s1[i] = p.s1 ?? p.s0;
    this.ay[i] = p.ay ?? 1; this.g[i] = p.g ?? 0; this.drag[i] = p.drag ?? 0;
    const a = lin(p.c0), b = lin(p.c1 ?? p.c0);
    this.c0[i * 3] = a[0]; this.c0[i * 3 + 1] = a[1]; this.c0[i * 3 + 2] = a[2];
    this.c1[i * 3] = b[0]; this.c1[i * 3 + 1] = b[1]; this.c1[i * 3 + 2] = b[2];
    this.mode[i] = p.mode ?? 0;
    this.flr[i] = p.flr ?? -1e9;
    this.bounce[i] = p.bounce ?? 0;
  }

  /** Begin a frame: reset the immediate-cube counter. Call before effects draw. */
  begin(): void {
    this.imm = 0;
  }

  /** Immediate cube (box centred on x,y,z) for this frame only. */
  draw(x: number, y: number, z: number, sx: number, sy: number, sz: number, hex: number): void {
    if (this.imm >= CAP - P_CAP) return;
    const c = lin(hex);
    this.put(this.imm + P_CAP, x, y, z, sx, sy, sz, c[0], c[1], c[2]);
    this.imm++;
  }
  drawRgb(x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, g: number, b: number): void {
    if (this.imm >= CAP - P_CAP) return;
    this.put(this.imm + P_CAP, x, y, z, sx, sy, sz, r, g, b);
    this.imm++;
  }

  private put(slot: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, r: number, g: number, b: number): void {
    const o = slot * 16;
    const m = this.mat;
    m[o] = sx; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const c = slot * 3;
    this.col[c] = r; this.col[c + 1] = g; this.col[c + 2] = b;
  }

  /** Advance particles and upload buffers. Call after effects ran for this frame. */
  step(dt: number): void {
    let i = 0;
    while (i < this.n) {
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) {
        this.removeAt(i);
        continue;
      }
      if (a > 0) {
        const d = Math.min(dt, a); // time actually simulated this frame
        this.vy[i] -= this.g[i] * d;
        const dr = this.drag[i];
        if (dr > 0) {
          const f = Math.exp(-dr * d);
          this.vx[i] *= f; this.vy[i] *= f; this.vz[i] *= f;
        }
        this.x[i] += this.vx[i] * d; this.y[i] += this.vy[i] * d; this.z[i] += this.vz[i] * d;
        const fl = this.flr[i];
        if (this.y[i] < fl) {
          this.y[i] = fl;
          const bn = this.bounce[i];
          if (bn > 0 && Math.abs(this.vy[i]) > 0.3) {
            this.vy[i] = -this.vy[i] * bn;
            this.vx[i] *= 0.6; this.vz[i] *= 0.6;
          } else {
            this.vy[i] = 0; this.vx[i] *= 0.3; this.vz[i] *= 0.3;
          }
        }
      }
      i++;
    }
    // write particle instances (slots 0..n-1), then immediate cubes sit at P_CAP.. -> compact them
    let k = 0;
    for (let j = 0; j < this.n; j++) {
      const a = this.age[j];
      if (a < 0) continue;
      const t = a / this.life[j];
      let s: number;
      if (this.mode[j] === 1) s = this.s0[j] + (this.s1[j] - this.s0[j]) * Math.sin(Math.PI * t);
      else s = this.s0[j] + (this.s1[j] - this.s0[j]) * t;
      if (s < 0.004) continue;
      const te = Math.pow(t, 0.75);
      const j3 = j * 3;
      const r = this.c0[j3] + (this.c1[j3] - this.c0[j3]) * te;
      const g = this.c0[j3 + 1] + (this.c1[j3 + 1] - this.c0[j3 + 1]) * te;
      const b = this.c0[j3 + 2] + (this.c1[j3 + 2] - this.c0[j3 + 2]) * te;
      this.put(k++, this.x[j], this.y[j], this.z[j], s, s * this.ay[j], s, r, g, b);
    }
    // move immediate cubes down behind the particles
    const immN = this.imm;
    if (k !== P_CAP && immN > 0) {
      this.mat.copyWithin(k * 16, P_CAP * 16, (P_CAP + immN) * 16);
      this.col.copyWithin(k * 3, P_CAP * 3, (P_CAP + immN) * 3);
    }
    this.total = k + immN;
    this.mesh.count = this.total;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  get count(): number {
    return this.total;
  }

  private removeAt(i: number): void {
    const l = --this.n;
    if (i === l) return;
    this.x[i] = this.x[l]; this.y[i] = this.y[l]; this.z[i] = this.z[l];
    this.vx[i] = this.vx[l]; this.vy[i] = this.vy[l]; this.vz[i] = this.vz[l];
    this.age[i] = this.age[l]; this.life[i] = this.life[l];
    this.s0[i] = this.s0[l]; this.s1[i] = this.s1[l];
    this.ay[i] = this.ay[l]; this.g[i] = this.g[l]; this.drag[i] = this.drag[l];
    for (let c = 0; c < 3; c++) { this.c0[i * 3 + c] = this.c0[l * 3 + c]; this.c1[i * 3 + c] = this.c1[l * 3 + c]; }
    this.mode[i] = this.mode[l]; this.flr[i] = this.flr[l]; this.bounce[i] = this.bounce[l];
  }

  clear(): void {
    this.n = 0;
    this.imm = 0;
    this.mesh.count = 0;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

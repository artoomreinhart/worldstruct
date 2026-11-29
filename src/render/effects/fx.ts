// Per-kind effect behaviours. Each effect is a `step(fx, dt, ctx)` driven by the layer.
import type { EffectKind } from '../../core/types';
import type { ParticleSystem } from './particles';

export interface Fx {
  kind: EffectKind;
  /** world position (X = tile x, Z = tile y) */
  x: number;
  z: number;
  /** terrain height under the effect, refreshed every frame */
  gy: number;
  /** radius in tiles */
  r: number;
  /** colour override (hex) or -1 */
  col: number;
  dur: number;
  t: number;
  /** on-screen quality 0.25..1 (scales spawn rates for off-screen effects) */
  q: number;
  acc: Record<string, number>;
  st: Record<string, any>;
}

export interface Ctx {
  P: ParticleSystem;
  /** terrain height at a world position */
  groundAt(x: number, z: number): number;
  shake(amp: number): void; // decaying impulse (tile units)
  rumble(amp: number): void; // per-frame continuous contribution
  flash(a: number): void;
}

export interface FxDef {
  dur: number;
  radius: number;
  step(fx: Fx, dt: number, c: Ctx): void;
}

const rnd = Math.random;
const rr = (a: number, b: number): number => a + (b - a) * rnd();
const TAU = Math.PI * 2;
const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (u: number): number => 1 - (1 - u) * (1 - u);

function rate(fx: Fx, key: string, perSec: number, dt: number, useQ = true): number {
  const a = (fx.acc[key] ?? 0) + perSec * dt * (useQ ? fx.q : 1);
  const n = Math.floor(a);
  fx.acc[key] = a - n;
  return n;
}

// ---- palettes ----------------------------------------------------------------------------------
const FIRE_HOT = [0xfff4c0, 0xffe070, 0xffc030];
const FIRE_MID = [0xff9a24, 0xff7a1c, 0xf06018];
const FIRE_END = 0xc02808;
const SMOKE_A = 0x76767e, SMOKE_B = 0x34343a;

function flameP(c: Ctx, x: number, y: number, z: number, scale: number, vyMul = 1, spread = 0.2): void {
  const hot = rnd() < 0.3;
  c.P.add({
    x: x + rr(-spread, spread), y, z: z + rr(-spread, spread),
    vx: rr(-0.15, 0.15), vy: rr(0.7, 1.5) * vyMul, vz: rr(-0.15, 0.15),
    life: rr(0.4, 0.85), s0: rr(0.11, 0.16) * scale, s1: 0.02, c0: hot ? pick(FIRE_HOT) : pick(FIRE_MID), c1: FIRE_END, drag: 0.5,
  });
}
function smokeP(c: Ctx, x: number, y: number, z: number, scale: number, o: { vy?: number; life?: number; col0?: number; col1?: number; spread?: number; s1?: number } = {}): void {
  c.P.add({
    x: x + rr(-0.08, 0.08), y, z: z + rr(-0.08, 0.08),
    vx: rr(-0.12, 0.2), vy: (o.vy ?? 0.8) * rr(0.8, 1.2), vz: rr(-0.12, 0.12),
    life: (o.life ?? 2) * rr(0.8, 1.2), s0: 0.08 * scale, s1: (o.s1 ?? 0.3) * scale, mode: 1,
    c0: o.col0 ?? SMOKE_A, c1: o.col1 ?? SMOKE_B, drag: 0.25,
  });
}
function sparkP(c: Ctx, x: number, y: number, z: number, speed: number, cols: number[], life = 0.35, g = 6): void {
  const a = rnd() * TAU, e = rr(0.2, 1.1);
  const sp = speed * rr(0.5, 1);
  c.P.add({
    x, y, z, vx: Math.cos(a) * sp * Math.cos(e), vy: Math.sin(e) * sp, vz: Math.sin(a) * sp * Math.cos(e),
    life: life * rr(0.7, 1.2), s0: rr(0.04, 0.07), s1: 0.01, c0: pick(cols), c1: 0xff8020, g, drag: 1.2,
  });
}

/** Ring of cubes lying on the ground. */
function ring(c: Ctx, cx: number, y: number, cz: number, radius: number, size: number, color: number, o: { n?: number; hgt?: number; wob?: number; t?: number } = {}): void {
  if (radius < 0.03) return;
  const n = o.n ?? Math.min(72, Math.max(10, Math.round((TAU * radius) / (size * 1.25))));
  const hgt = o.hgt ?? size * 0.7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const wob = o.wob ? Math.sin(a * 5 + (o.t ?? 0) * 8) * o.wob : 0;
    c.P.draw(cx + Math.cos(a) * radius, y + hgt / 2 + wob, cz + Math.sin(a) * radius, size, hgt, size, color);
  }
}
function lerpHex(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return ((ar + (br - ar) * t) << 16) | ((ag + (bg - ag) * t) << 8) | (ab + (bb - ab) * t);
}

// ================================================================================================
const meteor: FxDef = {
  dur: 3.4, radius: 1.3,
  step(fx, dt, c) {
    const T = 0.8;
    const tx = fx.x, tz = fx.z, ty = fx.gy + 0.08;
    const sx = tx + 7, sy = ty + 9, sz = tz - 3.5;
    if (fx.t < T) {
      const u = clamp01(fx.t / T);
      const e = 0.25 * u + 0.75 * u * u;
      const hx = sx + (tx - sx) * e, hy = sy + (ty - sy) * e, hz = sz + (tz - sz) * e;
      const dx = tx - sx, dy = ty - sy, dz = tz - sz;
      const dl = Math.hypot(dx, dy, dz);
      const ux = dx / dl, uy = dy / dl, uz = dz / dl;
      c.P.draw(hx, hy, hz, 0.3, 0.3, 0.3, 0xff7a20);
      c.P.draw(hx, hy, hz, 0.2, 0.2, 0.2, 0xffd860);
      c.P.draw(hx, hy, hz, 0.1, 0.1, 0.1, 0xffffff);
      for (let k = 1; k <= 7; k++) {
        const s = 0.26 - k * 0.028;
        c.P.draw(hx - ux * k * 0.34, hy - uy * k * 0.34, hz - uz * k * 0.34, s, s, s, k < 3 ? 0xffb030 : k < 5 ? 0xff7020 : 0xc83a10);
      }
      for (let n = rate(fx, 'tr', 200, dt); n > 0; n--) {
        c.P.add({ x: hx + rr(-0.08, 0.08), y: hy + rr(-0.08, 0.08), z: hz + rr(-0.08, 0.08), vx: -ux * rr(0.3, 1.2) + rr(-0.4, 0.4), vy: -uy * rr(0.3, 1.2) + rr(-0.2, 0.6), vz: -uz * rr(0.3, 1.2) + rr(-0.4, 0.4), life: rr(0.3, 0.7), s0: rr(0.1, 0.17), s1: 0.02, c0: pick(FIRE_HOT.concat(FIRE_MID)), c1: FIRE_END, drag: 1 });
      }
      for (let n = rate(fx, 'sm', 70, dt); n > 0; n--) smokeP(c, hx, hy, hz, 0.9, { vy: 0.2, life: 1.3, s1: 0.3 });
      if (fx.t > T - 0.5) c.rumble(0.03 * (fx.t - (T - 0.5)));
      return;
    }
    const t2 = fx.t - T;
    if (!fx.st.hit) {
      fx.st.hit = true;
      c.flash(1);
      c.shake(0.34);
      for (let i = 0; i < 16; i++) {
        const a = rnd() * TAU, sp = rr(1.5, 5) * fx.r;
        c.P.add({ x: tx + rr(-0.1, 0.1), y: ty + rr(0.05, 0.3), z: tz + rr(-0.1, 0.1), vx: Math.cos(a) * sp, vy: rr(0.2, 2.2), vz: Math.sin(a) * sp, life: rr(0.14, 0.3), s0: rr(0.2, 0.34), s1: 0.04, c0: 0xffffff, c1: 0xffb030, drag: 5 });
      }
      for (let i = 0; i < 38; i++) {
        const a = rnd() * TAU, sp = rr(0.8, 3.4) * fx.r;
        c.P.add({ x: tx, y: ty + 0.1, z: tz, vx: Math.cos(a) * sp, vy: rr(2.5, 6.5), vz: Math.sin(a) * sp, life: rr(1.0, 1.6), s0: rr(0.05, 0.11), s1: 0.03, c0: pick([0x6b4a2a, 0x8a8c92, 0xffa030, 0x3a3030, 0xff6a1c]), g: 10, flr: ty, bounce: 0.35, drag: 0.15 });
      }
      for (let i = 0; i < 22; i++) sparkP(c, tx, ty + 0.2, tz, 4.5 * fx.r, [0xffffff, 0xffe070, 0xff9a24], 0.8, 8);
    }
    // shock rings
    const R = fx.r * 1.7;
    if (t2 < 0.6) {
      const u = easeOut(t2 / 0.6);
      ring(c, tx, ty, tz, R * u, 0.1, lerpHex(0xffffff, 0xff6a1c, clamp01(t2 / 0.6)), { hgt: 0.12 * (1 - u * 0.6) });
      if (t2 > 0.08) ring(c, tx, ty, tz, R * 0.7 * easeOut((t2 - 0.08) / 0.52), 0.08, 0xffd060, { hgt: 0.08 });
    }
    if (t2 < 0.3) {
      const s = 0.6 * (1 - t2 / 0.3) * fx.r;
      c.P.draw(tx, ty + s / 2, tz, s, s, s, 0xffffff);
      c.P.draw(tx, ty + s * 0.5, tz, s * 1.5, s * 0.7, s * 1.5, 0xffb030);
    }
    // scorched crater
    if (t2 > 0.1) {
      const sh = clamp01((fx.dur - fx.t) / 0.8);
      const sz = 0.34 * sh;
      c.P.draw(tx, ty + 0.01, tz, 0.7 * fx.r * sh, 0.03, 0.7 * fx.r * sh, 0x1a100c);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + 0.3;
        c.P.draw(tx + Math.cos(a) * 0.38 * fx.r, ty + 0.012, tz + Math.sin(a) * 0.38 * fx.r, sz * fx.r, 0.03, sz * fx.r, 0x2a1a14);
      }
    }
    const fade = clamp01((fx.dur - fx.t) / 1.2);
    if (t2 < 2.4) {
      for (let n = rate(fx, 'fire', 34 * fx.r * fade, dt); n > 0; n--) {
        const a = rnd() * TAU, d = Math.sqrt(rnd()) * fx.r * 0.5;
        flameP(c, tx + Math.cos(a) * d, c.groundAt(tx + Math.cos(a) * d, tz + Math.sin(a) * d), tz + Math.sin(a) * d, 1.1, 1.1, 0.05);
      }
      for (let n = rate(fx, 'smoke', 15, dt); n > 0; n--) smokeP(c, tx, ty + 0.2, tz, 1.1, { vy: 1.3, life: 2.8, s1: 0.42 });
      for (let n = rate(fx, 'ember', 10, dt); n > 0; n--) c.P.add({ x: tx + rr(-0.3, 0.3), y: ty, z: tz + rr(-0.3, 0.3), vx: rr(-0.3, 0.3), vy: rr(1.0, 2.0), vz: rr(-0.3, 0.3), life: rr(0.8, 1.4), s0: 0.05, s1: 0.02, c0: 0xffa030, c1: 0x602010, drag: 0.3 });
    }
    c.rumble(0.05 * clamp01(1 - t2 / 1.2));
  },
};

const lightning: FxDef = {
  dur: 0.9, radius: 0.35,
  step(fx, dt, c) {
    const tx = fx.x, tz = fx.z, ty = fx.gy + 0.05;
    const top = ty + 8;
    const windows: [number, number][] = [[0, 0.1], [0.16, 0.25], [0.34, 0.42]];
    let flicker = -1;
    windows.forEach(([a, b], i) => { if (fx.t >= a && fx.t < b) flicker = i; });
    if (fx.st.lastFlicker !== flicker) {
      fx.st.lastFlicker = flicker;
      if (flicker >= 0) {
        // generate a new jagged path from the sky to the tile
        const pts: [number, number, number][] = [];
        const segs = 16;
        let x = tx + rr(-0.5, 0.5), z = tz + rr(-0.5, 0.5);
        for (let i = 0; i <= segs; i++) {
          const f = i / segs;
          const y = top + (ty - top) * f;
          pts.push([x, y, z]);
          const k = 1 - f; // converge to target
          x += rr(-0.28, 0.28) * (0.3 + k) + (tx - x) * 0.18 * f;
          z += rr(-0.28, 0.28) * (0.3 + k) + (tz - z) * 0.18 * f;
        }
        pts[segs] = [tx, ty, tz];
        fx.st.pts = pts;
        // branches
        const br: [number, number, number][][] = [];
        for (let b = 0; b < 2; b++) {
          const si = 5 + Math.floor(rnd() * 7);
          const p0 = pts[si];
          const dir = rnd() < 0.5 ? -1 : 1, axis = rnd() < 0.5;
          const bp: [number, number, number][] = [p0];
          let bx = p0[0], bz = p0[2], by = p0[1];
          for (let k = 0; k < 4; k++) { by -= 0.45; if (axis) bx += dir * rr(0.1, 0.3); else bz += dir * rr(0.1, 0.3); bp.push([bx, by, bz]); }
          br.push(bp);
        }
        fx.st.br = br;
        c.flash(flicker === 0 ? 1 : 0.6);
        if (flicker === 0) {
          c.shake(0.12);
          for (let i = 0; i < 18; i++) sparkP(c, tx, ty + 0.1, tz, 3.2, [0xffffff, 0xfff0a0, 0xa8c8ff], 0.45, 8);
          for (let i = 0; i < 5; i++) smokeP(c, tx + rr(-0.1, 0.1), ty + 0.1, tz + rr(-0.1, 0.1), 0.6, { vy: 0.6, life: 1.4, s1: 0.2 });
        } else c.shake(0.05);
      }
    }
    const pts = fx.st.pts as [number, number, number][] | undefined;
    if (flicker >= 0 && pts) {
      const seg = (p: [number, number, number], q: [number, number, number], w: number, col: number, glow: number) => {
        const h = Math.abs(p[1] - q[1]) + w;
        c.P.draw((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2 + 0, w, h, w, col);
        const dx = q[0] - p[0], dz = q[2] - p[2];
        if (Math.abs(dx) > 0.01) c.P.draw((p[0] + q[0]) / 2, q[1], q[2], Math.abs(dx) + w, w, w, col);
        if (Math.abs(dz) > 0.01) c.P.draw(p[0], q[1], (p[2] + q[2]) / 2, w, w, Math.abs(dz) + w, col);
        void glow;
      };
      for (let i = 0; i < pts.length - 1; i++) seg(pts[i], pts[i + 1], 0.13, 0x8fb4ff, 0);
      for (let i = 0; i < pts.length - 1; i++) seg(pts[i], pts[i + 1], 0.06, 0xffffff, 0);
      for (const b of fx.st.br as [number, number, number][][]) for (let i = 0; i < b.length - 1; i++) { seg(b[i], b[i + 1], 0.07, 0xc8dcff, 0); }
      // impact glow
      c.P.draw(tx, ty + 0.1, tz, 0.35, 0.2, 0.35, 0xffffff);
      c.P.draw(tx, ty + 0.05, tz, 0.6, 0.08, 0.6, 0xb0ccff);
    }
    if (fx.t > 0.42 && fx.t < 1.0) c.P.draw(tx, ty + 0.01, tz, 0.35, 0.03, 0.35, 0x20140c);
  },
};

const fire: FxDef = {
  dur: 6, radius: 0.5,
  step(fx, dt, c) {
    const fade = clamp01((fx.dur - fx.t) / 1.0) * clamp01(fx.t / 0.3 + 0.2);
    const R = fx.r;
    const area = 0.5 + R * R * 3;
    for (let n = rate(fx, 'f', 26 * area * fade, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R * 0.65;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      flameP(c, x, c.groundAt(x, z) + 0.02, z, 1.3, 1, 0.03);
    }
    // solid flame body (immediate), flickering
    const n = Math.max(3, Math.round(4 + R * 8));
    for (let i = 0; i < n; i++) {
      const a = (i * 2.399) % TAU, d = Math.sqrt((i + 0.5) / n) * R * 0.55;
      const fl = 0.5 + 0.5 * Math.sin(fx.t * (9 + (i % 3) * 3) + i * 1.7);
      const h = (0.16 + 0.2 * fl) * fade * (1.2 - d / (R + 0.2));
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      const y0 = c.groundAt(x, z);
      if (h > 0.02) {
        c.P.draw(x, y0 + h / 2, z, 0.2, h, 0.2, i % 2 ? 0xff7a1c : 0xe85a14);
        c.P.draw(x, y0 + h + 0.03, z, 0.12, 0.09, 0.12, fl > 0.5 ? 0xffe070 : 0xffc030);
      }
    }
    for (let k = rate(fx, 'e', 7 * area * fade, dt); k > 0; k--) c.P.add({ x: fx.x + rr(-R, R) * 0.5, y: fx.gy + 0.1, z: fx.z + rr(-R, R) * 0.5, vx: rr(-0.25, 0.25), vy: rr(0.9, 1.9), vz: rr(-0.25, 0.25), life: rr(0.9, 1.6), s0: 0.05, s1: 0.015, c0: 0xffa030, c1: 0x502010, drag: 0.3 });
    for (let k = rate(fx, 's', 7 * area * fade, dt); k > 0; k--) smokeP(c, fx.x + rr(-0.1, 0.1), fx.gy + 0.5, fx.z + rr(-0.1, 0.1), 0.9 + R * 0.3, { vy: 0.7, life: 2.2, s1: 0.32 });
  },
};

const smoke: FxDef = {
  dur: 4, radius: 0.4,
  step(fx, dt, c) {
    const fade = clamp01((fx.dur - fx.t) / 1.0);
    const c0 = fx.col >= 0 ? fx.col : SMOKE_A, c1 = fx.col >= 0 ? lerpHex(fx.col, 0x202024, 0.6) : SMOKE_B;
    for (let n = rate(fx, 's', 13 * (0.5 + fx.r) * fade, dt); n > 0; n--) smokeP(c, fx.x + rr(-fx.r, fx.r) * 0.3, fx.gy + 0.1, fx.z + rr(-fx.r, fx.r) * 0.3, 1.0, { vy: 0.8, life: 2.6, col0: c0, col1: c1, s1: 0.36 });
  },
};

const explosion: FxDef = {
  dur: 2.0, radius: 0.9,
  step(fx, dt, c) {
    const R = fx.r, ty = fx.gy + 0.1;
    if (!fx.st.hit) {
      fx.st.hit = true;
      c.flash(0.75);
      c.shake(0.2);
      for (let i = 0; i < 46; i++) {
        const a = rnd() * TAU, e = rr(-0.1, 1.2), sp = rr(1.2, 4.2) * R;
        c.P.add({ x: fx.x, y: ty + 0.1, z: fx.z, vx: Math.cos(a) * sp * Math.cos(e), vy: Math.sin(e) * sp + 0.8, vz: Math.sin(a) * sp * Math.cos(e), life: rr(0.35, 0.8), s0: rr(0.14, 0.26), s1: 0.03, c0: pick([0xffffff, 0xffe070, 0xffa030, 0xff6a1c]), c1: 0x7a1c08, drag: 3.2 });
      }
      for (let i = 0; i < 24; i++) {
        const a = rnd() * TAU, sp = rr(1.5, 4.5) * R;
        c.P.add({ x: fx.x, y: ty, z: fx.z, vx: Math.cos(a) * sp, vy: rr(2, 5.5), vz: Math.sin(a) * sp, life: rr(0.8, 1.3), s0: rr(0.05, 0.09), s1: 0.03, c0: pick([0xffa030, 0x6b4a2a, 0x8a8c92, 0xffe070]), g: 9, flr: ty - 0.05, bounce: 0.3 });
      }
      for (let i = 0; i < 10; i++) smokeP(c, fx.x + rr(-0.3, 0.3) * R, ty + 0.2, fx.z + rr(-0.3, 0.3) * R, 1.4, { vy: rr(0.6, 1.4), life: 1.8, s1: 0.5 });
    }
    if (fx.t < 0.5) {
      const u = easeOut(fx.t / 0.5);
      ring(c, fx.x, ty - 0.05, fx.z, R * 1.5 * u, 0.1, lerpHex(0xffffff, 0xff8a28, fx.t / 0.5), { hgt: 0.1 * (1 - u * 0.5) });
    }
    if (fx.t < 0.28) {
      const s = 0.8 * R * (1 - fx.t / 0.28);
      c.P.draw(fx.x, ty + s / 2, fx.z, s, s, s, 0xffffff);
      c.P.draw(fx.x, ty + s * 0.4, fx.z, s * 1.7, s * 0.8, s * 1.7, 0xffa030);
    }
    if (fx.t > 0.2 && fx.t < fx.dur - 0.5) c.P.draw(fx.x, ty - 0.08, fx.z, 0.8 * R, 0.03, 0.8 * R, 0x1c120c);
    for (let n = rate(fx, 'f', 14 * R * clamp01(1.4 - fx.t), dt); n > 0; n--) flameP(c, fx.x + rr(-0.4, 0.4) * R, ty, fx.z + rr(-0.4, 0.4) * R, 1.1);
    c.rumble(0.04 * clamp01(1 - fx.t / 0.8));
  },
};

const blessing: FxDef = {
  dur: 3.6, radius: 0.7,
  step(fx, dt, c) {
    const gold = fx.col >= 0 ? fx.col : 0xffe27a;
    const pale = lerpHex(gold, 0xffffff, 0.6);
    const R = fx.r;
    const env = clamp01(fx.t / 0.35) * clamp01((fx.dur - fx.t) / 0.7);
    if (!fx.st.init) { fx.st.init = true; c.flash(0.2); }
    const H = 2.8 * easeOut(clamp01(fx.t / 0.4));
    const w = 0.16 * (0.8 + 0.2 * Math.sin(fx.t * 7)) * env;
    if (env > 0.02) {
      const y0 = fx.gy;
      // light pillar: bright core + paler side strips, flickering height steps
      const steps = 14;
      for (let i = 0; i < steps; i++) {
        const f = i / steps;
        const h = (H / steps) * 1.02;
        const wi = w * (1.25 - f * 0.55) * (i % 3 === 0 ? 1.1 : 1);
        const col = lerpHex(0xffffff, gold, f * 0.8);
        c.P.draw(fx.x, y0 + h * (i + 0.5), fx.z, wi, h, wi, col);
        c.P.draw(fx.x, y0 + h * (i + 0.5), fx.z, wi * 2.1, h, wi * 0.7, pale);
        c.P.draw(fx.x, y0 + h * (i + 0.5), fx.z, wi * 0.7, h, wi * 2.1, pale);
      }
      c.P.draw(fx.x, y0 + 0.04, fx.z, w * 4.2, 0.06, w * 4.2, pale);
    }
    // soft expanding rings
    for (let k = 0; k < 2; k++) {
      const u = ((fx.t * 0.7 + k * 0.5) % 1);
      ring(c, fx.x, fx.gy + 0.02, fx.z, R * (0.3 + 1.0 * u), 0.07, lerpHex(gold, 0x806020, u), { hgt: 0.04 * (1 - u) + 0.01, n: 30 });
    }
    for (let n = rate(fx, 'sp', 26 * (0.6 + R) * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      c.P.add({ x, y: c.groundAt(x, z) + 0.05, z, vx: rr(-0.05, 0.05), vy: rr(0.45, 1.0), vz: rr(-0.05, 0.05), life: rr(1.4, 2.3), s0: 0.03, s1: rr(0.06, 0.1), mode: 1, c0: pick([gold, pale, 0xffffff]), c1: gold });
    }
  },
};

const curse: FxDef = {
  dur: 3.6, radius: 0.7,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.4) * clamp01((fx.dur - fx.t) / 0.7);
    const P1 = fx.col >= 0 ? fx.col : 0x7a2ab0;
    // swirl sinking down: 3 interleaved spiral arms, phase scrolls downward
    const arms = 3, per = 10;
    for (let a = 0; a < arms; a++) {
      for (let i = 0; i < per; i++) {
        const f = (i / per + fx.t * 0.55) % 1; // 0 top -> 1 bottom
        const ang = a * (TAU / arms) + f * 7 - fx.t * 2.5;
        const rad = R * (0.3 + 1.1 * f) * env + 0.02;
        const y = fx.gy + 0.1 + (1 - f) * 1.9 * env;
        const s = (0.12 + 0.08 * f) * env;
        c.P.draw(fx.x + Math.cos(ang) * rad, y, fx.z + Math.sin(ang) * rad, s, s, s, lerpHex(0x2a0a3a, P1, 1 - f * 0.7));
      }
    }
    ring(c, fx.x, fx.gy + 0.02, fx.z, R * 1.1 * env, 0.08, 0x3a1450, { hgt: 0.04, n: 28 });
    ring(c, fx.x, fx.gy + 0.02, fx.z, R * 0.55 * env, 0.07, P1, { hgt: 0.04, n: 16 });
    for (let n = rate(fx, 'mote', 12 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      c.P.add({ x: fx.x + Math.cos(a) * d, y: fx.gy + 0.1, z: fx.z + Math.sin(a) * d, vx: rr(-0.1, 0.1), vy: rr(0.25, 0.7), vz: rr(-0.1, 0.1), life: rr(1.2, 2), s0: 0.05, s1: 0.07, mode: 1, c0: pick([0x9ac040, 0x6a9a20, 0xb8d860]), c1: 0x3a5a10 });
    }
    for (let n = rate(fx, 'dark', 9 * env, dt); n > 0; n--) smokeP(c, fx.x + rr(-R, R) * 0.5, fx.gy + 0.1, fx.z + rr(-R, R) * 0.5, 0.9, { vy: 0.35, life: 1.8, col0: 0x4a1a64, col1: 0x1a0828, s1: 0.28 });
  },
};

const plague: FxDef = {
  dur: 5.5, radius: 1.6,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.5) * clamp01((fx.dur - fx.t) / 1.0);
    for (let n = rate(fx, 'p', 12 * (0.5 + R) * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      c.P.add({ x, y: c.groundAt(x, z) + rr(0.1, 0.5), z, vx: rr(-0.18, 0.28), vy: rr(0.05, 0.3), vz: rr(-0.18, 0.18), life: rr(2.2, 3.4), s0: 0.08, s1: rr(0.22, 0.36), mode: 1, c0: pick([0x7aa030, 0x9ac040, 0x5a8a28]), c1: 0x3a5a18, drag: 0.3 });
    }
    for (let n = rate(fx, 'spore', 14 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      c.P.add({ x: fx.x + Math.cos(a) * d, y: fx.gy + rr(0.1, 0.4), z: fx.z + Math.sin(a) * d, vx: rr(-0.1, 0.2), vy: rr(0.1, 0.5), vz: rr(-0.1, 0.1), life: rr(1.2, 2.4), s0: 0.04, s1: 0.05, mode: 1, c0: 0xc8e060, c1: 0x6a8a20 });
    }
  },
};

const rain: FxDef = {
  dur: 4.5, radius: 2.0,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.5) * clamp01((fx.dur - fx.t) / 0.8);
    const cy = fx.gy + 2.4;
    // cloud: clumped grey blocks drifting slowly
    const n = Math.round(10 + R * 8);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399 + fx.t * 0.06, d = Math.sqrt((i + 0.5) / n) * R * 0.95;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      const s = (0.34 + 0.22 * ((i * 7) % 5) / 4) * env;
      const bump = (i % 3) * 0.08;
      c.P.draw(x, cy + bump, z, s, s * 0.55, s, i % 2 ? 0xa4acb8 : 0x8a92a0);
      c.P.draw(x, cy + bump - s * 0.4, z, s * 0.8, s * 0.3, s * 0.8, 0x626a78);
      if (i % 3 === 0) c.P.draw(x, cy + bump + s * 0.4, z, s * 0.6, s * 0.3, s * 0.6, 0xc4cad4);
    }
    for (let k = rate(fx, 'r', 120 * (0.5 + R * R * 0.8) * env, dt, true); k > 0; k--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      const gy = c.groundAt(x, z);
      const h = cy - gy - 0.2;
      const vy = -rr(6.5, 8.5);
      const fall = h / -vy;
      c.P.add({ x, y: cy - 0.2, z, vx: 0.3, vy, vz: 0, life: fall, s0: 0.035, ay: 6, c0: pick([0x6aa8f0, 0x8cc4ff, 0x4a88d8]), c1: 0x4a88d8 });
      c.P.add({ x, y: gy + 0.04, z, vx: rr(-0.3, 0.3), vy: rr(0.4, 1.0), vz: rr(-0.3, 0.3), life: 0.28, s0: 0.05, s1: 0.015, c0: 0xd8ecff, c1: 0x6aa8f0, g: 6, delay: fall });
    }
  },
};

const earthquake: FxDef = {
  dur: 3.8, radius: 2.0,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.3) * clamp01((fx.dur - fx.t) / 1.0);
    if (!fx.st.init) {
      fx.st.init = true;
      c.shake(0.28);
      // pre-generate crack paths radiating from the centre
      const cracks: [number, number, number][][] = [];
      const nC = 5 + Math.round(R * 1.5);
      for (let i = 0; i < nC; i++) {
        const a0 = (i / nC) * TAU + rr(-0.3, 0.3);
        const path: [number, number, number][] = [];
        let x = fx.x, z = fx.z, a = a0;
        const L = R * rr(0.55, 1.0);
        const stepL = 0.16;
        for (let d = 0; d < L; d += stepL) {
          path.push([x, z, d]);
          a += rr(-0.7, 0.7);
          // axis-aligned jogs keep the voxel look
          if (Math.abs(Math.cos(a)) > Math.abs(Math.sin(a))) x += Math.sign(Math.cos(a)) * stepL; else z += Math.sign(Math.sin(a)) * stepL;
        }
        cracks.push(path);
      }
      fx.st.cracks = cracks;
    }
    c.rumble((0.11 + 0.05 * Math.sin(fx.t * 31)) * env);
    // cracks grow over the first second
    const grow = clamp01(fx.t / 0.9);
    for (const path of fx.st.cracks as [number, number, number][][]) {
      const L = path.length * grow;
      for (let i = 0; i < L; i++) {
        const [x, z] = path[i];
        c.P.draw(x, c.groundAt(x, z) + 0.015, z, 0.17, 0.035, 0.17, i % 3 === 0 ? 0x2a1a10 : 0x120a06);
      }
    }
    for (let n = rate(fx, 'd', 11 * (0.5 + R) * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      c.P.add({ x, y: c.groundAt(x, z) + 0.05, z, vx: rr(-0.3, 0.3), vy: rr(0.5, 1.1), vz: rr(-0.3, 0.3), life: rr(0.9, 1.5), s0: 0.08, s1: rr(0.24, 0.36), mode: 1, c0: pick([0xb09a78, 0xa08a68, 0x948470]), c1: 0x6a5a48, drag: 0.8 });
    }
    for (let n = rate(fx, 'p', 22 * (0.5 + R) * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d;
      const gy = c.groundAt(x, z);
      c.P.add({ x, y: gy + 0.04, z, vx: rr(-0.3, 0.3), vy: rr(1.4, 3.0), vz: rr(-0.3, 0.3), life: rr(0.6, 1.1), s0: rr(0.04, 0.07), s1: 0.04, c0: pick([0x4a3a2a, 0x6a5a48, 0x2a2018, 0x8a8478]), g: 11, flr: gy + 0.03, bounce: 0.4 });
    }
  },
};

const eruption: FxDef = {
  dur: 5.5, radius: 1.2,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.5) * clamp01((fx.dur - fx.t) / 1.2);
    if (!fx.st.init) { fx.st.init = true; c.flash(0.25); c.shake(0.3); }
    c.rumble((0.14 + 0.05 * Math.sin(fx.t * 27)) * env);
    // glowing vent + lava pool
    const gy = fx.gy;
    for (let i = 0; i < 9; i++) {
      const a = i * 2.399, d = Math.sqrt((i + 0.5) / 9) * R * 0.5;
      const fl = 0.5 + 0.5 * Math.sin(fx.t * 6 + i * 2.1);
      c.P.draw(fx.x + Math.cos(a) * d, gy + 0.05, fx.z + Math.sin(a) * d, 0.22, 0.1 + 0.05 * fl, 0.22, lerpHex(0xff5a14, 0xffc030, fl) * (env > 0.05 ? 1 : 0));
    }
    // fountain
    for (let n = rate(fx, 'fo', 95 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, sp = rr(0.1, 0.9) * R;
      c.P.add({ x: fx.x + rr(-0.1, 0.1), y: gy + 0.1, z: fx.z + rr(-0.1, 0.1), vx: Math.cos(a) * sp, vy: rr(3.2, 5.6), vz: Math.sin(a) * sp, life: rr(0.9, 1.5), s0: rr(0.1, 0.17), s1: 0.04, c0: pick([0xffe070, 0xffc030, 0xff8a1c]), c1: 0x8a1c08, g: 6.5, drag: 0.1 });
    }
    // lava bombs
    for (let n = rate(fx, 'bomb', 5 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, sp = rr(1.2, 3.2) * R;
      c.P.add({ x: fx.x, y: gy + 0.3, z: fx.z, vx: Math.cos(a) * sp, vy: rr(4.0, 6.2), vz: Math.sin(a) * sp, life: rr(1.4, 2.0), s0: rr(0.14, 0.2), s1: 0.1, c0: 0xffa030, c1: 0x4a1008, g: 7, flr: gy, bounce: 0.25 });
      c.P.add({ x: fx.x, y: gy + 0.3, z: fx.z, vx: Math.cos(a) * sp, vy: rr(4.0, 6.2), vz: Math.sin(a) * sp, life: 0.2, s0: 0.1, s1: 0.1, c0: 0xffe070, g: 7, delay: 0 });
    }
    // ash plume
    for (let n = rate(fx, 'ash', 20 * env, dt); n > 0; n--) {
      c.P.add({ x: fx.x + rr(-0.15, 0.15), y: gy + 1.4, z: fx.z + rr(-0.15, 0.15), vx: rr(0.05, 0.35), vy: rr(1.1, 2.0), vz: rr(-0.1, 0.1), life: rr(2.4, 3.4), s0: 0.12, s1: 0.55, mode: 1, c0: pick([0x4a4a52, 0x3a3a40, 0x5a5a62]), c1: 0x7a7a84, drag: 0.15 });
    }
    for (let n = rate(fx, 'sm', 10 * env, dt); n > 0; n--) smokeP(c, fx.x + rr(-0.5, 0.5) * R, gy + 0.2, fx.z + rr(-0.5, 0.5) * R, 1.2, { vy: 0.5, life: 2, col0: 0xff7a24, col1: 0x3a3a40, s1: 0.4 });
  },
};

/** White-hot through fire to ash; u = 0 hottest .. 1 coldest. */
const NUKE_RAMP = [0xffffff, 0xfff0a0, 0xffb030, 0xe8601c, 0xa8401c];
const NUKE_ASH = [0x8a868c, 0x6e6a70, 0x58545c, 0x9a969c];
/** Colour of one cube of the cloud: glowing while hot, settling into its own shade of ash. */
function nukeHex(heat: number, shade: number): number {
  const ash = NUKE_ASH[shade & 3];
  const h = clamp01(heat);
  return h >= 1 ? ash : lerpHex(ramp(NUKE_RAMP, h), ash, h * h * h);
}
function ramp(stops: number[], u: number): number {
  const p = clamp01(u) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(p));
  return lerpHex(stops[i], stops[i + 1], p - i);
}

/** Blinding flash, a ground shock front, then a fireball that climbs on a stem and cools into a mushroom cloud. */
const nuke: FxDef = {
  dur: 9.5, radius: 6,
  step(fx, dt, c) {
    const S = Math.max(0.75, Math.min(1.6, fx.r / 6)); // size of the cloud
    const x = fx.x, z = fx.z, gy = fx.gy + 0.05;
    const t = fx.t;
    const fade = clamp01((fx.dur - t) / 2.4);
    if (!fx.st.init) {
      fx.st.init = true;
      c.shake(0.6);
      for (let i = 0; i < 44; i++) {
        const a = rnd() * TAU, sp = rr(1.5, 6) * S;
        c.P.add({ x, y: gy + 0.1, z, vx: Math.cos(a) * sp, vy: rr(2.5, 7), vz: Math.sin(a) * sp, life: rr(1.0, 1.8), s0: rr(0.06, 0.12), s1: 0.03, c0: pick([0xffffff, 0xffe070, 0xffa030, 0x3a3030, 0x8a8c92]), g: 10, flr: gy, bounce: 0.3, drag: 0.15 });
      }
      for (let i = 0; i < 26; i++) sparkP(c, x, gy + 0.3, z, 6 * S, [0xffffff, 0xffe070, 0xff9a24], 0.9, 7);
    }
    if (t < 0.35) c.flash(1);
    c.rumble(0.13 * clamp01(1 - t / 3.5));

    // ground shock front with a dust surge rolling out behind it
    const reach = fx.r * 1.6;
    if (t < 1.7) {
      const u = easeOut(t / 1.7);
      const rad = reach * u;
      ring(c, x, gy, z, rad, 0.16, lerpHex(0xffffff, 0xb8b0a0, clamp01(t / 0.8)), { hgt: 0.32 * (1 - u * 0.7), n: Math.min(110, Math.max(12, Math.round((TAU * rad) / 0.3))) });
      ring(c, x, gy, z, rad * 0.84, 0.12, 0xd8c8a4, { hgt: 0.12 });
      for (let n = rate(fx, 'dust', 90, dt); n > 0; n--) {
        const a = rnd() * TAU, d = rad * rr(0.75, 1);
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        c.P.add({ x: px, y: c.groundAt(px, pz) + 0.05, z: pz, vx: Math.cos(a) * 0.8, vy: rr(0.2, 0.7), vz: Math.sin(a) * 0.8, life: rr(0.8, 1.5), s0: 0.08, s1: 0.32, mode: 1, c0: pick([0xcdbb94, 0xb8a47c, 0x9a8a6c]), c1: 0x6a6258, drag: 1 });
      }
    }

    // the fireball: swells, then climbs and cools from white heat to ash
    const rise = easeOut(clamp01(t / 4.2));
    const cy = gy + 0.5 * S + 4.4 * S * rise;
    const capR = (0.7 + 0.9 * easeOut(clamp01(t / 3))) * S * easeOut(clamp01(t / 0.6));
    const cool = clamp01((t - 0.5) / 6.5);
    const step = 0.36 * S;
    const cube = step * (0.3 + 0.7 * fade);
    const PROFILE = [0.5, 0.86, 1, 0.9, 0.55];
    for (let j = 0; j < PROFILE.length; j++) {
      const ly = cy + (j - 1.6) * 0.3 * S;
      const lr = capR * PROFILE[j];
      for (let rad = 0, k = 0; rad <= lr; rad += step, k++) {
        // the middle layers are hollow: only what can be seen is drawn
        if (j > 0 && j < PROFILE.length - 1 && rad < lr - 0.8 * S) continue;
        const n = k === 0 ? 1 : Math.round((TAU * rad) / step);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + j * 0.7 + t * 0.25 * (k & 1 ? 1 : -1);
          const h = ((i * 7 + j * 13 + k * 29) % 11) / 11;
          // the core and underside stay hot longest; the rim rolls over into ash first
          const heat = cool * 1.1 + (rad / Math.max(0.01, capR)) * 0.3 + (j - 1) * 0.07 + (h - 0.5) * 0.3;
          c.P.draw(x + Math.cos(a) * rad, ly + Math.sin(t * 3 + h * TAU) * 0.03, z + Math.sin(a) * rad, cube, cube, cube, nukeHex(heat, i + j * 3 + k));
        }
      }
    }

    // the stem, flared at its foot and under the cap
    const top = cy - 0.5 * S;
    const sw = 0.26 * S * (0.4 + 0.6 * fade);
    for (let y = gy + 0.1, k = 0; y < top; y += 0.26 * S, k++) {
      const f = (y - gy) / Math.max(0.1, top - gy);
      const w = sw * (1.5 - 0.6 * Math.sin(f * Math.PI));
      const wob = Math.sin(t * 2 + k * 0.9) * 0.05 * S;
      c.P.draw(x + wob, y, z - wob, w, 0.3 * S, w, nukeHex(cool * 1.1 + 0.3 + (k % 3) * 0.08 - f * 0.15, k));
    }
    // condensation collar
    if (t > 1.2 && t < 5.5) ring(c, x, gy + (top - gy) * 0.55, z, capR * 0.72, 0.13 * S, 0xe8e8f0, { hgt: 0.1 * S });

    // firestorm at the foot, and smoke feeding the stem
    if (t > 0.3 && t < 7) {
      for (let n = rate(fx, 'fire', 16 * fx.r * fade, dt); n > 0; n--) {
        const a = rnd() * TAU, d = Math.sqrt(rnd()) * fx.r * 0.8;
        const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        flameP(c, px, c.groundAt(px, pz), pz, 1.2, 1.1, 0.05);
      }
      for (let n = rate(fx, 'smoke', 14, dt); n > 0; n--) smokeP(c, x + rr(-0.4, 0.4) * S, gy + 0.3, z + rr(-0.4, 0.4) * S, 1.6 * S, { vy: 1.6, life: 2.6, s1: 0.5, col0: 0x8a5a3a, col1: 0x3a3a40 });
    }
    // as it cools the cap sheds drifting ash
    if (t > 3) {
      for (let n = rate(fx, 'ash', 26, dt); n > 0; n--) {
        const a = rnd() * TAU, d = Math.sqrt(rnd()) * capR;
        c.P.add({ x: x + Math.cos(a) * d, y: cy + rr(-0.4, 0.4) * S, z: z + Math.sin(a) * d, vx: Math.cos(a) * 0.25, vy: rr(-0.1, 0.3), vz: Math.sin(a) * 0.25, life: rr(2, 3.2), s0: 0.14 * S, s1: 0.5 * S, mode: 1, c0: pick(NUKE_ASH), c1: 0x8a8a92, drag: 0.3 });
      }
    }
  },
};

const flood: FxDef = {
  dur: 4.2, radius: 3.0,
  step(fx, dt, c) {
    const R = fx.r;
    const u = clamp01(fx.t / 2.8);
    const rad = 0.25 + (R - 0.25) * easeOut(u);
    const env = clamp01((fx.dur - fx.t) / 1.0);
    if (!fx.st.init) { fx.st.init = true; c.shake(0.08); }
    c.rumble(0.04 * env);
    const gy = fx.gy;
    // leading wave band (thick ring) + foam crest + trailing shimmer
    for (let b = 0; b < 3; b++) {
      const rr0 = rad - b * 0.16;
      if (rr0 < 0.1) continue;
      const col = b === 0 ? 0x6ab4f0 : b === 1 ? 0x3a8ad8 : 0x2a6ab8;
      ring(c, fx.x, gy + 0.01, fx.z, rr0, 0.14, col, { hgt: (0.1 - b * 0.02) * env + 0.02, n: Math.min(90, Math.round((TAU * rr0) / 0.12)) });
    }
    const nF = Math.min(60, Math.round((TAU * rad) / 0.2));
    for (let i = 0; i < nF; i++) {
      const a = (i / nF) * TAU + fx.t * 0.2;
      const bob = 0.05 + 0.05 * Math.sin(fx.t * 9 + i * 1.7);
      c.P.draw(fx.x + Math.cos(a) * (rad + 0.08), gy + 0.1 + bob, fx.z + Math.sin(a) * (rad + 0.08), 0.1, 0.07, 0.1, i % 3 ? 0xffffff : 0xcfe8ff);
    }
    if (u > 0.2) {
      const trail = Math.max(0.1, rad - 0.55);
      ring(c, fx.x, gy + 0.01, fx.z, trail * 0.9, 0.12, 0x4a98e0, { hgt: 0.04 * env + 0.01, n: Math.min(70, Math.round((TAU * trail) / 0.18)), wob: 0.02, t: fx.t });
    }
    for (let n = rate(fx, 'sp', 40 * rad * env, dt); n > 0; n--) {
      const a = rnd() * TAU;
      c.P.add({ x: fx.x + Math.cos(a) * rad, y: gy + 0.1, z: fx.z + Math.sin(a) * rad, vx: Math.cos(a) * 0.5 + rr(-0.2, 0.2), vy: rr(0.8, 1.8), vz: Math.sin(a) * 0.5 + rr(-0.2, 0.2), life: rr(0.3, 0.6), s0: 0.06, s1: 0.02, c0: pick([0xffffff, 0xcfe8ff, 0x6ab4f0]), c1: 0x3a8ad8, g: 6 });
    }
  },
};

const tornado: FxDef = {
  dur: 6.5, radius: 0.9,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.6) * clamp01((fx.dur - fx.t) / 0.9);
    const wx = fx.x + Math.cos(fx.t * 0.9) * R * 0.9, wz = fx.z + Math.sin(fx.t * 0.65) * R * 0.9;
    const gy = c.groundAt(wx, wz);
    const H = 2.6 * env;
    const layers = 14;
    for (let i = 0; i < layers; i++) {
      const f = i / (layers - 1);
      const rad = (0.1 + 0.62 * f * f + 0.14 * f) * (0.9 + R * 0.4);
      const y = gy + 0.08 + H * f;
      const off = Math.sin(fx.t * 2.2 + f * 5) * 0.08 * f;
      const sp = fx.t * (7 - f * 2.5);
      for (let k = 0; k < 4; k++) {
        const a = sp + (k * TAU) / 4 + i * 0.9;
        const s = 0.17 + 0.1 * f;
        c.P.draw(wx + off + Math.cos(a) * rad, y, wz + Math.sin(a) * rad, s, H / layers * 1.1 + 0.03, s, (i + k) % 3 === 0 ? 0xc8c0b0 : (i + k) % 3 === 1 ? 0x8e8a84 : 0x6a655e);
      }
    }
    // orbiting debris
    for (let i = 0; i < 12; i++) {
      const f = ((i * 0.37 + fx.t * 0.25) % 1);
      const rad = (0.15 + 0.6 * f) * (0.8 + R * 0.25) + 0.1;
      const a = fx.t * (5 - f * 2) + i * 1.9;
      const col = [0x6b4a2a, 0x3f8a3a, 0x9a7a4a, 0xc8c0b0][i % 4];
      c.P.draw(wx + Math.cos(a) * rad, gy + 0.2 + H * f * 0.95, wz + Math.sin(a) * rad, 0.07, 0.05, 0.1, col);
    }
    for (let n = rate(fx, 'dust', 16 * env, dt); n > 0; n--) {
      const a = rnd() * TAU;
      c.P.add({ x: wx + Math.cos(a) * 0.3, y: gy + 0.06, z: wz + Math.sin(a) * 0.3, vx: Math.cos(a + 1.5) * 0.8, vy: rr(0.2, 0.6), vz: Math.sin(a + 1.5) * 0.8, life: rr(0.7, 1.2), s0: 0.08, s1: 0.2, mode: 1, c0: pick([0xb0a088, 0x948470]), c1: 0x6a5a48, drag: 0.8 });
    }
    c.rumble(0.035 * env);
  },
};

const battle: FxDef = {
  dur: 3.0, radius: 0.8,
  step(fx, dt, c) {
    const R = fx.r;
    const env = clamp01(fx.t / 0.3) * clamp01((fx.dur - fx.t) / 0.6);
    for (let n = rate(fx, 'd', 18 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R * 0.8;
      c.P.add({ x: fx.x + Math.cos(a) * d, y: fx.gy + 0.1, z: fx.z + Math.sin(a) * d, vx: rr(-0.25, 0.25), vy: rr(0.2, 0.7), vz: rr(-0.25, 0.25), life: rr(0.8, 1.4), s0: 0.1, s1: rr(0.22, 0.34), mode: 1, c0: pick([0xcdbb94, 0xb8a47c, 0xd8c8a4]), c1: 0x8a7a60, drag: 0.5 });
    }
    // clashing steel sparks
    for (let n = rate(fx, 'cl', 9 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R * 0.6;
      const x = fx.x + Math.cos(a) * d, z = fx.z + Math.sin(a) * d, y = fx.gy + rr(0.15, 0.35);
      c.P.add({ x, y, z, life: 0.1, s0: 0.14, s1: 0.06, c0: 0xffffff });
      for (let k = 0; k < 4; k++) sparkP(c, x, y, z, 2.2, [0xffffff, 0xe8f0ff, 0xfff0a0], 0.3, 6);
    }
    // arrow volleys: arcs toward the melee
    for (let n = rate(fx, 'ar', 3 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = R * rr(1.6, 2.4);
      const sx = fx.x + Math.cos(a) * d, sz = fx.z + Math.sin(a) * d;
      const T = 0.85, ex = fx.x + rr(-0.3, 0.3), ez = fx.z + rr(-0.3, 0.3);
      const vx = (ex - sx) / T, vz = (ez - sz) / T, g = 8;
      const vy = (g * T) / 2 - 0.0; // lands at same height
      for (let k = 0; k < 3; k++) c.P.add({ x: sx - vx * 0.03 * k, y: fx.gy + 0.2 - vy * 0.0 + 0, z: sz - vz * 0.03 * k, vx, vy, vz, g, life: T, s0: k === 0 ? 0.06 : 0.045, c0: k === 0 ? 0xffffff : 0x5a3d26, delay: k * 0.03 });
    }
    // glints
    for (let n = rate(fx, 'gl', 12 * env, dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * R * 0.7;
      c.P.add({ x: fx.x + Math.cos(a) * d, y: fx.gy + rr(0.2, 0.5), z: fx.z + Math.sin(a) * d, life: 0.18, s0: 0.05, s1: 0.02, c0: 0xffffff, mode: 1 });
    }
  },
};

const conversion: FxDef = {
  dur: 2.6, radius: 1.0,
  step(fx, dt, c) {
    const col = fx.col >= 0 ? fx.col : 0xffe890;
    const pale = lerpHex(col, 0xffffff, 0.55);
    if (!fx.st.init) { fx.st.init = true; c.flash(0.12); }
    for (let k = 0; k < 3; k++) {
      const u = (fx.t - k * 0.35) / 1.6;
      if (u < 0 || u > 1) continue;
      ring(c, fx.x, fx.gy + 0.03, fx.z, 0.15 + fx.r * 1.4 * easeOut(u), 0.08 + 0.02 * (1 - u), lerpHex(col, 0x302010, u * u), { hgt: 0.06 * (1 - u) + 0.02 });
    }
    // brief light column at the centre
    const cu = clamp01(fx.t / 0.2) * clamp01((0.9 - fx.t) / 0.5);
    if (cu > 0) {
      c.P.draw(fx.x, fx.gy + 0.5 * cu, fx.z, 0.12, 1.0 * cu, 0.12, pale);
      c.P.draw(fx.x, fx.gy + 0.35 * cu, fx.z, 0.22, 0.7 * cu, 0.22, col);
    }
    for (let n = rate(fx, 'm', 16 * clamp01((fx.dur - fx.t) / 0.8), dt); n > 0; n--) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * fx.r * 0.9;
      c.P.add({ x: fx.x + Math.cos(a) * d, y: fx.gy + 0.05, z: fx.z + Math.sin(a) * d, vy: rr(0.5, 1.1), vx: rr(-0.05, 0.05), vz: rr(-0.05, 0.05), life: rr(1.0, 1.6), s0: 0.03, s1: 0.08, mode: 1, c0: pick([col, pale, 0xffffff]), c1: col });
    }
  },
};

const founding: FxDef = {
  dur: 2.2, radius: 0.9,
  step(fx, dt, c) {
    const gold = fx.col >= 0 ? fx.col : 0xffd860;
    if (!fx.st.init) {
      fx.st.init = true;
      c.flash(0.15);
      for (let i = 0; i < 42; i++) {
        const a = rnd() * TAU, e = rr(0.2, 1.3), sp = rr(1.2, 3.4) * (0.5 + fx.r * 0.6);
        c.P.add({ x: fx.x, y: fx.gy + 0.15, z: fx.z, vx: Math.cos(a) * sp * Math.cos(e), vy: Math.sin(e) * sp + 1.0, vz: Math.sin(a) * sp * Math.cos(e), life: rr(0.7, 1.3), s0: rr(0.05, 0.1), s1: 0.02, c0: pick([gold, 0xffffff, 0xfff0a0]), c1: 0xe08a20, g: 5, drag: 1.4 });
      }
    }
    for (let k = 0; k < 2; k++) {
      const u = (fx.t - k * 0.18) / 0.9;
      if (u < 0 || u > 1) continue;
      ring(c, fx.x, fx.gy + 0.03, fx.z, 0.12 + fx.r * 1.3 * easeOut(u), 0.09, lerpHex(0xfff0a0, gold, u), { hgt: 0.06 * (1 - u) + 0.015 });
    }
    for (let n = rate(fx, 'r', 14 * clamp01((fx.dur - fx.t) / 0.7), dt); n > 0; n--) {
      c.P.add({ x: fx.x + rr(-0.4, 0.4) * fx.r, y: fx.gy + 0.1, z: fx.z + rr(-0.4, 0.4) * fx.r, vy: rr(0.5, 1.1), life: rr(0.8, 1.4), s0: 0.03, s1: 0.07, mode: 1, c0: pick([gold, 0xffffff]), c1: gold });
    }
  },
};

const levelup: FxDef = {
  dur: 2.3, radius: 0.5,
  step(fx, dt, c) {
    const gold = fx.col >= 0 ? fx.col : 0xffd840;
    const env = clamp01((fx.dur - fx.t) / 0.6);
    for (let n = rate(fx, 'plus', 7 * env, dt); n > 0; n--) {
      const x = fx.x + rr(-0.35, 0.35) * (0.6 + fx.r), z = fx.z + rr(-0.35, 0.35) * (0.6 + fx.r), y = fx.gy + 0.15;
      const vy = rr(0.7, 1.2), big = rnd() < 0.5;
      const s = big ? 0.1 : 0.075, col = rnd() < 0.7 ? gold : 0xffffff, life = rr(1.3, 1.8);
      const o = s * 1.0 + 0.01;
      // plus sign: centre + 4 arms, all rising together (arms laid on the screen-facing diagonal: x & z)
      c.P.add({ x, y, z, vy, life, s0: s, s1: s, c0: col, c1: 0xe08a20, mode: 0 });
      for (const [dx, dz] of [[o, 0], [-o, 0], [0, o], [0, -o]]) c.P.add({ x: x + dx, y, z: z + dz, vy, life, s0: s, s1: s, c0: col, c1: 0xe08a20 });
      if (big) { c.P.add({ x, y: y + o, z, vy, life, s0: s, s1: s, c0: col, c1: 0xe08a20 }); c.P.add({ x, y: y - o, z, vy, life, s0: s, s1: s, c0: col, c1: 0xe08a20 }); }
    }
    for (let n = rate(fx, 'dot', 14 * env, dt); n > 0; n--) {
      c.P.add({ x: fx.x + rr(-0.35, 0.35), y: fx.gy + 0.1, z: fx.z + rr(-0.35, 0.35), vy: rr(0.5, 1.2), life: rr(0.8, 1.4), s0: 0.03, s1: 0.05, mode: 1, c0: 0xffffff, c1: gold });
    }
    ring(c, fx.x, fx.gy + 0.02, fx.z, 0.2 + 0.5 * easeOut(clamp01(fx.t / 0.8)), 0.06, gold, { hgt: 0.03, n: 16 });
  },
};

const death: FxDef = {
  dur: 2.8, radius: 0.3,
  step(fx, dt, c) {
    const env = clamp01((fx.dur - fx.t) / 0.7);
    const u = fx.t / fx.dur;
    for (let n = rate(fx, 'w', 12 * env, dt); n > 0; n--) {
      c.P.add({ x: fx.x + rr(-0.05, 0.05), y: fx.gy + 0.1 + u * 0.4, z: fx.z + rr(-0.05, 0.05), vx: rr(-0.08, 0.08), vy: rr(0.35, 0.7), vz: rr(-0.08, 0.08), life: rr(1.0, 1.8), s0: 0.08, s1: 0.02, c0: 0xf4f4ff, c1: 0x8a8aa6, drag: 0.1 });
    }
    // the spirit: a small wisp that sways upward
    const y = fx.gy + 0.2 + u * 1.4;
    const sw = Math.sin(fx.t * 4) * 0.06, sw2 = Math.cos(fx.t * 3) * 0.05;
    const s = 0.2 * env;
    c.P.draw(fx.x + sw, y, fx.z + sw2, s, s, s, 0xffffff);
    c.P.draw(fx.x + sw * 1.4, y - 0.1, fx.z + sw2 * 1.4, s * 0.75, s * 0.8, s * 0.75, 0xdcdcf0);
    c.P.draw(fx.x + sw * 2, y - 0.19, fx.z + sw2 * 2, s * 0.5, s * 0.7, s * 0.5, 0xb4b4d0);
  },
};

const terraform: FxDef = {
  dur: 1.8, radius: 1.0,
  step(fx, dt, c) {
    const R = fx.r;
    const dirt = fx.col >= 0 ? fx.col : 0x8a6a42;
    if (!fx.st.init) {
      fx.st.init = true;
      c.shake(0.06);
      for (let i = 0; i < 32; i++) {
        const a = rnd() * TAU, sp = rr(0.4, 1.8) * R, gy = fx.gy;
        c.P.add({ x: fx.x + Math.cos(a) * 0.2, y: gy + 0.1, z: fx.z + Math.sin(a) * 0.2, vx: Math.cos(a) * sp, vy: rr(1.4, 3.2), vz: Math.sin(a) * sp, life: rr(0.7, 1.2), s0: rr(0.05, 0.1), s1: 0.05, c0: pick([dirt, lerpHex(dirt, 0xffffff, 0.2), lerpHex(dirt, 0x000000, 0.3), 0x6a8a3a]), g: 9, flr: gy + 0.03, bounce: 0.3 });
      }
      for (let i = 0; i < 14; i++) smokeP(c, fx.x + rr(-0.5, 0.5) * R, fx.gy + 0.1, fx.z + rr(-0.5, 0.5) * R, 1.1, { vy: rr(0.4, 0.9), life: 1.3, col0: 0xb8a888, col1: 0x7a6a50, s1: 0.34 });
    }
    if (fx.t < 0.8) ring(c, fx.x, fx.gy + 0.02, fx.z, 0.1 + R * 1.2 * easeOut(fx.t / 0.8), 0.1, lerpHex(0xc8b890, dirt, fx.t / 0.8), { hgt: 0.07 * (1 - fx.t / 0.8) + 0.02 });
    c.rumble(0.03 * clamp01(1 - fx.t / 0.8));
  },
};

export const FX_DEFS: Record<EffectKind, FxDef> = {
  meteor, lightning, fire, smoke, explosion, blessing, curse, plague, rain, earthquake, eruption, nuke, flood, tornado, battle, conversion, founding, levelup, death, terraform,
};

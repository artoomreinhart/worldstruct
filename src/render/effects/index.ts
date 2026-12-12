// Visual effects layer: a pooled voxel-particle system (one InstancedMesh) plus per-kind effect
// behaviours (fx.ts). Everything lives under `group`; the render core adds it to the scene.
//   spawn()   cheap & safe to hammer; drops requests when too many effects are alive
//   update()  advances with frame.dt (clamped) and anchors effects to frame.groundY
//   shake()   current combined camera shake amplitude in tile units (<= 0.35)
//   flash()   0..1 white flash that decays quickly

import * as THREE from 'three';
import type { EffectSpec } from '../../core/types';
import type { EffectsFrame, EffectsLayer } from '../contract';
import { FX_DEFS, type Ctx, type Fx } from './fx';
import { ParticleSystem } from './particles';

const MAX_FX = 64;
const SHAKE_CAP = 0.35;

/** Cheap hooks the battlefield layer uses for clash sparks and dust (not part of the EffectsLayer contract). */
export interface BattleFx {
  /** 'spark' = a steel clash, 'dust' = a ground puff, 'kick' = a few small dust motes. Ground height `gy` supplied by the caller. */
  puff(x: number, z: number, gy: number, kind: 'spark' | 'dust' | 'kick'): void;
  /** Fraction of the particle pool in use (callers rate-limit on it). */
  load(): number;
  clearTransient(): void;
}

export function createEffectsLayer(): EffectsLayer & BattleFx {
  const group = new THREE.Group();
  group.name = 'effects';
  const P = new ParticleSystem();
  group.add(P.mesh);

  const fxs: Fx[] = [];
  let impulse = 0;
  let rumbleAcc = 0;
  let shakeOut = 0;
  let flashV = 0;
  let curFrame: EffectsFrame | null = null;
  let curVis = 1;
  const ndc = new THREE.Vector3();

  const ctx: Ctx = {
    P,
    groundAt(x, z) {
      return curFrame ? curFrame.groundY(Math.round(x), Math.round(z)) : 0;
    },
    shake(a) {
      impulse = Math.max(impulse, a * curVis);
    },
    rumble(a) {
      rumbleAcc += a * curVis;
    },
    flash(a) {
      flashV = Math.max(flashV, a * curVis);
    },
  };

  const DUST = [0xcdbb94, 0xb8a47c, 0xd8c8a4];
  const rr = (a: number, b: number): number => a + (b - a) * Math.random();
  const layer: EffectsLayer & BattleFx = {
    group,

    puff(x, z, gy, kind): void {
      if (P.load > 0.75) return;
      if (kind === 'spark') {
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2, e = rr(0.3, 1.1), sp = rr(0.5, 1.4);
          P.add({
            x, y: gy + rr(0.12, 0.25), z, vx: Math.cos(a) * sp * Math.cos(e), vy: Math.sin(e) * sp, vz: Math.sin(a) * sp * Math.cos(e),
            life: rr(0.2, 0.4), s0: 0.045, s1: 0.01, c0: k === 0 ? 0xffffff : 0xfff0a0, c1: 0xff8020, g: 6, drag: 1.2,
          });
        }
      }
      const n = kind === 'dust' ? 3 : kind === 'kick' ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        P.add({
          x: x + Math.cos(a) * 0.08, y: gy + 0.05, z: z + Math.sin(a) * 0.08, vx: Math.cos(a) * 0.18, vy: rr(0.12, 0.4), vz: Math.sin(a) * 0.18,
          life: rr(0.5, 0.95), s0: 0.04, s1: kind === 'dust' ? 0.15 : 0.1, mode: 1, c0: DUST[(Math.random() * 3) | 0], c1: 0x8a7a60, drag: 0.8,
        });
      }
    },
    load: () => P.load,
    clearTransient() {
      fxs.length = 0;
      P.clear();
      shakeOut = impulse = rumbleAcc = flashV = 0;
    },


    spawn(effect: EffectSpec): void {
      const def = FX_DEFS[effect?.kind];
      if (!def || fxs.length >= MAX_FX) return;
      const x = Number(effect.x), y = Number(effect.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      fxs.push({
        kind: effect.kind,
        x,
        z: y,
        gy: 0,
        r: effect.radius !== undefined && effect.radius > 0 ? effect.radius : def.radius,
        col: effect.color !== undefined ? effect.color : -1,
        dur: effect.duration !== undefined && effect.duration > 0 ? effect.duration : def.dur,
        t: 0,
        q: 1,
        acc: {},
        st: {},
      });
    },

    update(frame: EffectsFrame): void {
      const dt = Math.min(Math.max(Number.isFinite(frame.dt) ? frame.dt : 0, 0), 0.1);
      curFrame = frame;
      P.begin();
      rumbleAcc = 0;
      for (let i = fxs.length - 1; i >= 0; i--) {
        const fx = fxs[i];
        fx.gy = frame.groundY(Math.round(fx.x), Math.round(fx.z));
        // off-screen effects: weaker shake/flash and fewer particles
        ndc.set(fx.x, fx.gy, fx.z).project(frame.camera);
        const on = Math.abs(ndc.x) < 1.3 && Math.abs(ndc.y) < 1.3 && ndc.z < 1;
        curVis = on ? 1 : 0.15;
        fx.q = on ? 1 : 0.3;
        if (P.load > 0.9) fx.q *= 0.5;
        FX_DEFS[fx.kind].step(fx, dt, ctx);
        fx.t += dt;
        if (fx.t >= fx.dur) fxs.splice(i, 1);
      }
      curVis = 1;
      P.step(dt);
      impulse *= Math.exp(-dt * 4.5);
      if (impulse < 0.001) impulse = 0;
      shakeOut = Math.min(SHAKE_CAP, impulse + rumbleAcc);
      flashV *= Math.exp(-dt * 7);
      if (flashV < 0.01) flashV = 0;
    },

    shake: () => shakeOut,
    flash: () => Math.min(1, flashV),

    dispose(): void {
      fxs.length = 0;
      P.dispose();
      group.remove(P.mesh);
    },
  };
  // dev/debug hook (not part of the contract)
  group.userData.stats = () => ({ fx: fxs.length, particles: P.n, instances: P.count });
  return layer;
}

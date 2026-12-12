// Battlefield layer: draws every Regiment of every Battle in world.battles as a formation of individual
// figures (instanced voxel models: soldiers, guns, vehicles, fliers), plus volleys (arrows, tracers, shells,
// rockets, beams, plasma), the fallen and their wrecks, and clash feedback.
// Every model and formation follows the regiment's own tech age (Regiment.age), so two sides of one battle
// may be centuries apart.
// At far zoom the figures become sub-pixel noise, so each regiment is drawn as a flat unit card instead.
//
// Nothing here runs when world.battles is empty. All hot loops reuse pre-allocated pools.

import * as THREE from 'three';
import { BATTLE_STEPS_PER_DAY, Biome, MAX_TECH_AGE, PROJECTILE_KINDS, WATCH_TPS, type ProjectileKind } from '../core/constants';
import { battleColors } from '../core/battle-colors';
import { hash2 } from '../core/rng';
import type { Battle, Regiment, RegimentKind, Volley, World } from '../core/types';
import type { CameraRig } from './camera';
import type { ModelKind, ModelLibrary } from './contract';
import type { BattleFx } from './effects';
import type { BattleLabel } from './labels';
import { BucketSet, type Bucket } from './movers';
import { hexRGB, s2l, type RGB } from './palette';
import { topY } from './terrain';

// ---------------------------------------------------------------- tuning
/** Largest regiment shows at most this many figures. */
const FIGS_PER_BIG_REGIMENT = 22;
/** One battle shows at most this many figures. */
const MAX_BATTLE_FIGS = 900;
/** All battles together. */
const MAX_TOTAL_FIGS = 2500;
const MAX_CORPSES = 700;
const MAX_SHOTS = 600;
/** Little glowing cubes: muzzle flashes, explosions, smoke and plasma trails. */
const MAX_BITS = 1100;
/** Bits plus beam segments drawn in one frame. */
const MAX_GLOW = 1600;
/** At this many art-pixels per tile or fewer, regiments are drawn as flat unit cards. */
export const CARD_ZOOM_MAX = 8;
const CORPSE_FADE = 2.2;
const STEP_SECONDS = 1 / (BATTLE_STEPS_PER_DAY * WATCH_TPS);

/**
 * How a figure moves. `foot` covers men and horses; `wheel` guns and ground vehicles; `walker` mechs;
 * `hover` floats low or high on a steady field; `rotor` is a flier whose blades flicker; `swarm` a cloud.
 */
type Gait = 'foot' | 'wheel' | 'walker' | 'hover' | 'rotor' | 'swarm';

export interface KindInfo {
  model: ModelKind;
  /** spacing between figures across the front / between ranks (tiles) */
  fs: number;
  rs: number;
  mounted: boolean;
  /** ranks that fight in melee */
  reach: number;
  /** extra looseness (0..1) */
  loose: number;
  /** how many times more men one figure stands for than a classic foot soldier */
  per: number;
  /** draw size of the figure (long machines are drawn a little small so ranks stay clear of each other) */
  size: number;
  gait: Gait;
  /** where its shots leave from: tiles ahead of the figure and above the ground */
  mf: number;
  mh: number;
  /** corpse variant this unit's losses leave behind, or -1 for fallen soldiers */
  wreck: number;
  wreckScale: number;
}
const CLASSIC_MODEL: Record<RegimentKind, ModelKind> = {
  infantry: 'soldier_infantry', spearmen: 'soldier_spear', archers: 'soldier_archer', skirmishers: 'soldier_skirmisher',
  cavalry: 'soldier_cavalry', horse_archers: 'soldier_horse_archer', guard: 'soldier_guard',
};
const kind = (k: RegimentKind, fs: number, rs: number, o: Partial<KindInfo> = {}): KindInfo => ({
  model: CLASSIC_MODEL[k], fs, rs, mounted: false, reach: 1, loose: 0, per: 1, size: 1, gait: 'foot', mf: 0.2, mh: 0.2, wreck: -1, wreckScale: 1, ...o,
});
/** Formation per tech age (index = age) and role. Big machines are few and widely spaced. */
export const FORMATIONS: Array<Record<RegimentKind, KindInfo>> = [
  // Classic
  {
    infantry: kind('infantry', 0.14, 0.15, { reach: 2 }),
    spearmen: kind('spearmen', 0.14, 0.15, { reach: 3 }),
    archers: kind('archers', 0.16, 0.17, { loose: 0.05 }),
    skirmishers: kind('skirmishers', 0.17, 0.18, { loose: 0.18 }),
    cavalry: kind('cavalry', 0.22, 0.3, { mounted: true, loose: 0.02 }),
    horse_archers: kind('horse_archers', 0.23, 0.3, { mounted: true, loose: 0.1 }),
    guard: kind('guard', 0.15, 0.16, { reach: 2 }),
  },
  // Industrial: close-ordered lines and horse, with a few guns and cars
  {
    infantry: kind('infantry', 0.175, 0.22, { reach: 2, per: 1.2, mf: 0.4, mh: 0.16 }),
    spearmen: kind('spearmen', 0.185, 0.22, { reach: 2, per: 1.25, mf: 0.1, mh: 0.4 }),
    archers: kind('archers', 0.58, 0.6, { per: 5, size: 0.9, gait: 'wheel', mf: 0.4, mh: 0.17, wreck: 4 }),
    skirmishers: kind('skirmishers', 0.26, 0.28, { per: 1.5, loose: 0.14, mf: 0.42, mh: 0.1 }),
    cavalry: kind('cavalry', 0.25, 0.36, { mounted: true, per: 1.3, loose: 0.02, mf: 0.3, mh: 0.28, wreck: 2 }),
    horse_archers: kind('horse_archers', 0.5, 0.66, { per: 3.8, size: 0.9, gait: 'wheel', mf: 0.36, mh: 0.3, wreck: 3 }),
    guard: kind('guard', 0.19, 0.23, { reach: 2, per: 1.25, mf: 0.4, mh: 0.16 }),
  },
  // Modern: dispersed infantry, tanks and aircraft
  {
    infantry: kind('infantry', 0.26, 0.28, { per: 1.9, loose: 0.16, mf: 0.3, mh: 0.1 }),
    spearmen: kind('spearmen', 0.36, 0.38, { per: 2.5, loose: 0.08, mf: 0.42, mh: 0.16 }),
    archers: kind('archers', 0.6, 0.7, { per: 5.2, size: 0.85, gait: 'wheel', mf: 0.42, mh: 0.36, wreck: 4 }),
    skirmishers: kind('skirmishers', 0.4, 0.4, { per: 2.2, loose: 0.24, mf: 0.45, mh: 0.1 }),
    cavalry: kind('cavalry', 0.56, 0.82, { per: 5.2, size: 0.85, gait: 'wheel', mf: 0.44, mh: 0.24, wreck: 2 }),
    horse_archers: kind('horse_archers', 0.74, 0.76, { per: 5.6, size: 0.82, gait: 'rotor', mf: 0.2, mh: 0.38, wreck: 3 }),
    guard: kind('guard', 0.26, 0.27, { per: 1.9, loose: 0.2, mf: 0.3, mh: 0.17 }),
  },
  // Information
  {
    infantry: kind('infantry', 0.52, 0.66, { per: 4.6, size: 0.85, gait: 'wheel', mf: 0.23, mh: 0.26, wreck: 4, wreckScale: 0.8 }),
    spearmen: kind('spearmen', 0.42, 0.4, { per: 2.5, loose: 0.1, mf: 0.4, mh: 0.22 }),
    archers: kind('archers', 0.6, 0.8, { per: 5.4, size: 0.85, gait: 'wheel', mf: 0.12, mh: 0.4, wreck: 4 }),
    skirmishers: kind('skirmishers', 0.48, 0.44, { per: 2.5, loose: 0.14, mf: 0.34, mh: 0.46 }),
    cavalry: kind('cavalry', 0.62, 0.84, { per: 5.2, size: 0.85, gait: 'wheel', mf: 0.44, mh: 0.24, wreck: 2 }),
    horse_archers: kind('horse_archers', 0.74, 0.82, { per: 5.8, size: 0.85, gait: 'rotor', mf: 0.26, mh: 0.36, wreck: 3 }),
    guard: kind('guard', 0.26, 0.27, { per: 1.9, loose: 0.18, mf: 0.3, mh: 0.17 }),
  },
  // Fusion
  {
    infantry: kind('infantry', 0.3, 0.31, { reach: 2, per: 1.9, size: 0.9, loose: 0.08, mf: 0.32, mh: 0.18 }),
    spearmen: kind('spearmen', 0.42, 0.36, { per: 2.4, loose: 0.06, mf: 0.45, mh: 0.22 }),
    archers: kind('archers', 0.62, 0.72, { per: 5.2, size: 0.9, gait: 'wheel', mf: 0.4, mh: 0.4, wreck: 4 }),
    skirmishers: kind('skirmishers', 0.36, 0.36, { per: 1.9, loose: 0.22, gait: 'rotor', mf: 0.22, mh: 0.28, wreck: 3, wreckScale: 0.45 }),
    cavalry: kind('cavalry', 0.64, 0.86, { per: 5.2, size: 0.85, gait: 'hover', mf: 0.42, mh: 0.3, wreck: 2 }),
    horse_archers: kind('horse_archers', 0.64, 0.7, { per: 4, size: 0.9, gait: 'hover', mf: 0.2, mh: 0.32, wreck: 3, wreckScale: 0.85 }),
    guard: kind('guard', 0.5, 0.52, { reach: 2, per: 3.4, size: 0.95, gait: 'walker', mf: 0.38, mh: 0.4, wreck: 4, wreckScale: 0.85 }),
  },
  // Stellar
  {
    infantry: kind('infantry', 0.27, 0.35, { reach: 2, per: 1.9, size: 0.9, mf: 0.27, mh: 0.11 }),
    spearmen: kind('spearmen', 0.31, 0.33, { reach: 2, per: 2, mf: 0.45, mh: 0.16 }),
    archers: kind('archers', 0.68, 0.66, { per: 5.6, size: 0.95, gait: 'wheel', mf: 0.4, mh: 0.42, wreck: 4 }),
    skirmishers: kind('skirmishers', 0.44, 0.42, { per: 2.1, loose: 0.24, gait: 'swarm', mf: 0.35, mh: 0.22, wreck: 3, wreckScale: 0.35 }),
    cavalry: kind('cavalry', 0.84, 0.86, { per: 7.5, gait: 'walker', mf: 0.45, mh: 0.7, wreck: 2 }),
    horse_archers: kind('horse_archers', 0.78, 0.76, { per: 5.2, size: 0.85, gait: 'hover', mf: 0.22, mh: 0.56, wreck: 3 }),
    guard: kind('guard', 0.31, 0.32, { reach: 2, per: 1.9, gait: 'hover', mf: 0.35, mh: 0.22 }),
  },
];
const KIND_LIST: RegimentKind[] = ['infantry', 'spearmen', 'archers', 'skirmishers', 'cavalry', 'horse_archers', 'guard'];
/** Kinds with so few, large figures that they are arranged wide and never lunge. */
const isBig = (i: KindInfo): boolean => i.per >= 2.5;
const clampAge = (age: number | undefined): number => Math.max(0, Math.min(MAX_TECH_AGE, Math.floor(age ?? 0)));
export const formationFor = (age: number | undefined, k: RegimentKind): KindInfo => FORMATIONS[clampAge(age)][k] ?? FORMATIONS[0].infantry;

/** Motion per gait: walk bob, lean, how far it lunges, turn rate, scatter when broken and stride rate. */
const MOTION: Record<Gait, { bob: number; lean: number; lunge: number; turn: number; scatter: number; stride: number }> = {
  foot: { bob: 1, lean: 1, lunge: 1, turn: 9, scatter: 1, stride: 1 },
  wheel: { bob: 0.12, lean: 0, lunge: 0, turn: 4, scatter: 0.5, stride: 1.2 },
  walker: { bob: 0.9, lean: 0, lunge: 0, turn: 4, scatter: 0.5, stride: 0.55 },
  hover: { bob: 0, lean: 0.25, lunge: 0, turn: 6, scatter: 0.7, stride: 1 },
  rotor: { bob: 0, lean: 0.3, lunge: 0, turn: 5, scatter: 0.7, stride: 1 },
  swarm: { bob: 0, lean: 0, lunge: 0.6, turn: 8, scatter: 0.8, stride: 1 },
};
const floats = (g: Gait): boolean => g === 'hover' || g === 'rotor' || g === 'swarm';
/** The gait of the general's mount, command vehicle or platform. */
const GENERAL_GAIT: Gait[] = ['foot', 'foot', 'wheel', 'wheel', 'hover', 'hover'];

export interface BattleEnv {
  world: World;
  fx: BattleFx;
}

// ---------------------------------------------------------------- records
interface Fig {
  x: number;
  y: number;
  h: number;
  ang: number;
  seed: number;
  /** scatter vector used when the formation dissolves */
  sx: number;
  sy: number;
  run: number;
  /** when this figure last fired one of the shots in the air */
  fireAt: number;
}

interface Reg {
  id: number;
  stamp: number;
  kind: RegimentKind;
  age: number;
  info: KindInfo;
  cx: number;
  cy: number;
  face: number;
  cf: number;
  sf: number;
  cvx: number;
  cvy: number;
  sp: number;
  figs: Fig[];
  alive: number;
  cap: number;
  files: number;
  ranks: number;
  fileSpace: number;
  rankSpace: number;
  back: number;
  hitAt: number;
  walkPh: number;
  shotAt: number;
  puffT: number;
  dis: number;
  hex: number;
  rgb: RGB;
  stale: boolean;
  first: boolean;
  bx: number;
  by: number;
  gx: number;
  gy: number;
  gAng: number;
  cardW: number;
  cardD: number;
}

interface Bat {
  id: number;
  stamp: number;
  regs: Map<number, Reg>;
  mpf: number;
  seen: Int32Array;
  seenN: number;
  seenPtr: number;
  /** 0 offscreen, 1 cards, 2 figures */
  view: number;
}

interface Corpse {
  on: boolean;
  bid: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  /** tech age of the regiment it fell from */
  age: number;
  scale: number;
  rgb: RGB;
  fade: number;
  /** seconds a wreck still smokes */
  smoke: number;
}

/** A missile in the air (or a beam being fired). */
interface Shot {
  on: boolean;
  bid: number;
  kind: ProjectileKind;
  /** age of the shooter: picks the model and the colour of its light */
  age: number;
  t: number;
  T: number;
  sx: number;
  sz: number;
  ex: number;
  ez: number;
  sy: number;
  ey: number;
  apex: number;
  yaw: number;
  dist: number;
  /** the shooter's colour, lightened, for beams */
  r: number;
  g: number;
  b: number;
  launched: boolean;
  /** time to the next puff of trail */
  trail: number;
  /** lobbed by artillery: bigger bursts */
  heavy: boolean;
}

const TAU = Math.PI * 2;
/** Draw size of each missile model: [direct fire, lobbed by artillery]. */
const SHOT_SIZE: Record<ProjectileKind, [number, number]> = {
  arrow: [1.75, 1.75], bullet: [1.15, 1.15], shell: [0.65, 0.85], rocket: [0.75, 0.95], laser: [1, 1], plasma: [0.6, 0.85],
};
const wrapPi = (a: number): number => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};
const frac = (v: number): number => v - Math.floor(v);
const lin3 = (c: RGB): RGB => [s2l(c[0]), s2l(c[1]), s2l(c[2])];

/** Flat unit cards for far zoom: outline, fill, facing marker. Three instanced boxes. */
class CardSet {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private n = [0, 0, 0];
  private cap = 256;
  constructor() {
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 3; i++) {
      const m = new THREE.InstancedMesh(geo, mat, this.cap);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3), 3);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      this.meshes.push(m);
      this.group.add(m);
    }
  }
  begin(): void {
    this.n[0] = this.n[1] = this.n[2] = 0;
  }
  add(layer: number, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number, rgb: RGB, k = 1): void {
    const i = this.n[layer];
    if (i >= this.cap) return;
    this.n[layer]++;
    const m = this.meshes[layer].instanceMatrix.array as Float32Array;
    const o = i * 16;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    m[o] = c * sx; m[o + 1] = 0; m[o + 2] = -s * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * sz; m[o + 9] = 0; m[o + 10] = c * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const ca = this.meshes[layer].instanceColor!.array as Float32Array;
    ca[i * 3] = rgb[0] * k; ca[i * 3 + 1] = rgb[1] * k; ca[i * 3 + 2] = rgb[2] * k;
  }
  end(): void {
    for (let l = 0; l < 3; l++) {
      const m = this.meshes[l];
      m.count = this.n[l];
      m.visible = this.n[l] > 0;
      if (this.n[l] > 0) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.needsUpdate = true;
      }
    }
  }
  dispose(): void {
    this.meshes[0].geometry.dispose();
    (this.meshes[0].material as THREE.Material).dispose();
    for (const m of this.meshes) m.dispose();
    this.group.clear();
  }
}

type Tone = [RGB, RGB];
const tone = (from: number, to: number): Tone => [lin3(hexRGB(from)), lin3(hexRGB(to))];
const FLASH_TONE = tone(0xfff8d8, 0xffa828);
const FIRE_TONE = tone(0xffe060, 0xc83c10);
const EMBER_TONE = tone(0xffa030, 0x602008);
const SMOKE_TONE = tone(0x77716a, 0x3a3734);
const POWDER_TONE = tone(0xf0ece2, 0xa8a49a);
const TRAIL_TONE = tone(0xdcd6cc, 0x6c6862);
const DIRT_TONE = tone(0x8a6c48, 0x4a3a28);
/** [hot core, outer] for plasma: green-white in the Fusion age, violet in the Stellar age. */
const plasmaTone = (age: number): Tone => (age >= 5 ? PLASMA_STELLAR : PLASMA_FUSION);
const PLASMA_FUSION = tone(0xd8fff0, 0x10c890);
const PLASMA_STELLAR = tone(0xffd0f8, 0x8030d8);
const WHITE_LIN: RGB = [1, 1, 1];

/**
 * Unlit cubes in one instanced mesh. Short-lived particles ("bits") live in a pool; beam segments are drawn
 * afresh each frame. Being unlit they read as light against the shaded terrain.
 */
class GlowSet {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private pool: Array<{
    on: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number;
    s0: number; s1: number; g: number; tone: Tone;
  }> = [];
  private ptr = 0;
  live = 0;

  constructor() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, MAX_GLOW);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLOW * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (let i = 0; i < MAX_BITS; i++) {
      this.pool.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, s0: 0, s1: 0, g: 0, tone: FLASH_TONE });
    }
  }

  clear(): void {
    for (const bit of this.pool) bit.on = false;
    this.live = 0;
  }

  /** Fraction of the particle pool in use. */
  get load(): number {
    return this.live / MAX_BITS;
  }

  bit(x: number, y: number, z: number, life: number, s0: number, s1: number, t: Tone, vx = 0, vy = 0, vz = 0, g = 0): void {
    if (this.live >= MAX_BITS) return;
    let p = this.pool[this.ptr];
    for (let i = 0; i < MAX_BITS && p.on; i++) {
      this.ptr = (this.ptr + 1) % MAX_BITS;
      p = this.pool[this.ptr];
    }
    this.ptr = (this.ptr + 1) % MAX_BITS;
    this.live++;
    p.on = true;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.t = 0; p.life = life; p.s0 = s0; p.s1 = s1; p.g = g; p.tone = t;
  }

  /** A fireball of the given size (tiles) with flung debris and a column of smoke. */
  burst(x: number, y: number, z: number, size: number, hot: Tone, outer: Tone, smoke: boolean): void {
    this.bit(x, y + size * 0.3, z, 0.14, size * 0.75, size * 0.4, hot);
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * TAU;
      const v = size * (1 + Math.random() * 2);
      this.bit(x, y + size * 0.2, z, 0.24 + Math.random() * 0.22, size * 0.42, size * 0.12, outer, Math.cos(a) * v, size * (1 + Math.random() * 2.4), Math.sin(a) * v, 2.2);
    }
    if (!smoke || this.load > 0.7) return;
    for (let k = 0; k < 3; k++) {
      this.bit(
        x + (Math.random() - 0.5) * size * 0.6, y + size * 0.3, z + (Math.random() - 0.5) * size * 0.6,
        0.6 + Math.random() * 0.6, size * 0.22, size * 0.5, SMOKE_TONE, 0, 0.18 + Math.random() * 0.22, 0,
      );
    }
  }

  begin(): void {
    this.n = 0;
  }

  /** A box `len` long (along its heading) and `thick` square, centred on (x, y, z), for this frame only. */
  draw(x: number, y: number, z: number, yaw: number, pitch: number, len: number, thick: number, r: number, g: number, b: number): void {
    const i = this.n;
    if (i >= MAX_GLOW) return;
    this.n++;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const o = i * 16;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    m[o] = c * cp * len; m[o + 1] = sp * len; m[o + 2] = -s * cp * len; m[o + 3] = 0;
    m[o + 4] = -c * sp * thick; m[o + 5] = cp * thick; m[o + 6] = s * sp * thick; m[o + 7] = 0;
    m[o + 8] = s * thick; m[o + 9] = 0; m[o + 10] = c * thick; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const ca = this.mesh.instanceColor!.array as Float32Array;
    ca[i * 3] = r; ca[i * 3 + 1] = g; ca[i * 3 + 2] = b;
  }

  /** Advance and draw the particles (`hidden` at card zoom: they still age). */
  step(dt: number, hidden: boolean): void {
    if (this.live === 0) return;
    for (const p of this.pool) {
      if (!p.on) continue;
      p.t += dt;
      if (p.t >= p.life) {
        p.on = false;
        this.live--;
        continue;
      }
      p.vy -= p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (hidden) continue;
      const u = p.t / p.life;
      const sc = p.s0 + (p.s1 - p.s0) * u;
      const [a, b] = p.tone;
      this.draw(p.x, p.y, p.z, 0.6, 0, sc, sc, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
    }
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const tmp = { x: 0, y: 0 };
const tmp2 = { x: 0, y: 0 };

export class Battlefield {
  readonly group = new THREE.Group();
  /** Captions for the label overlay (reused every frame). */
  readonly labels: BattleLabel[] = [];
  /** Armies currently inside an active battle: the strategic army model is hidden for them. */
  readonly activeArmies = new Set<number>();

  private buckets: BucketSet;
  private cards = new CardSet();
  private glow = new GlowSet();
  private states = new Map<number, Bat>();
  private stamp = 0;
  /** buckets by age, made the first time an age takes the field */
  private units: Array<Bucket[][] | undefined> = [];
  private generals: Array<Bucket[] | undefined> = [];
  private corpses: Corpse[] = [];
  private corpsePtr = 0;
  private corpseUsed = 0;
  private shots: Shot[] = [];
  private shotUsed = 0;
  private fieldId = 0;
  highlight: { field: number; regiment: number } | null = null;
  private gold: RGB = [1, 0.73, 0.22];
  private puffBudget = 0;
  private blastBudget = 0;
  private time = 0;
  private hadAny = false;
  private white: RGB = [1, 1, 1];
  private dark: RGB = [0.16, 0.12, 0.1];

  constructor(private env: BattleEnv, lib: ModelLibrary, mat: THREE.Material) {
    this.buckets = new BucketSet(this.group, lib, mat);
    this.group.add(this.cards.group, this.glow.mesh);
    for (let i = 0; i < MAX_CORPSES; i++) {
      this.corpses.push({ on: false, bid: 0, x: 0, y: 0, z: 0, yaw: 0, v: 0, age: 0, scale: 1, rgb: [1, 1, 1], fade: -1, smoke: 0 });
    }
    for (let i = 0; i < MAX_SHOTS; i++) {
      this.shots.push({
        on: false, bid: 0, kind: 'arrow', age: 0, t: 0, T: 1, sx: 0, sz: 0, ex: 0, ez: 0, sy: 0, ey: 0, apex: 0, yaw: 0, dist: 1,
        r: 1, g: 1, b: 1, launched: false, trail: 0, heavy: false,
      });
    }
  }

  /** A click can hit a figure on either end of the line, including detached
   * stragglers. Project the rendered positions, so hills and interpolation match. */
  pick(b: Battle, rig: CameraRig, u: number, v: number, tolerance: number): number | null {
    const bat = this.states.get(b.id);
    if (!bat || bat.stamp !== this.stamp || b.endTick !== null) return null;
    let best = Infinity, id: number | null = null;
    const test = (reg: number, x: number, y: number, z: number, size: number) => {
      rig.screenOffset(x, y, z, tmp2);
      const d = (tmp2.x - u) ** 2 + (tmp2.y - v) ** 2;
      if (d < best && d <= Math.max(tolerance, size * rig.ppu) ** 2) {
        best = d;
        id = reg;
      }
    };
    for (const r of b.regiments) {
      const rs = bat.regs.get(r.id);
      if (!rs || r.state === 'gone' || rs.alive <= 0) continue;
      if (bat.view === 1) {
        test(r.id, rs.cx, this.hAt(rs.cx, rs.cy) + 0.1, rs.cy, r.frontage / 2);
        continue;
      }
      const h = this.hAt(rs.bx, rs.by);
      test(r.id, rs.bx, h + 0.31, rs.by, 0.17);
      const big = isBig(rs.info);
      for (let i = 0; i < rs.alive; i++) {
        const f = rs.figs[i];
        test(r.id, f.x, f.h + (big ? 0.19 : 0.1), f.y, big ? 0.24 : 0.12);
      }
    }
    return id;
  }

  private unitBuckets(age: number, k: RegimentKind): Bucket[] {
    const set = (this.units[age] ??= []);
    const i = Math.max(0, KIND_LIST.indexOf(k));
    return (set[i] ??= [0, 1, 2].map((p) => this.buckets.get(formationFor(age, KIND_LIST[i]).model, p, age)));
  }

  private generalBuckets(age: number): Bucket[] {
    return (this.generals[age] ??= [0, 1, 2].map((p) => this.buckets.get('soldier_general', p, age)));
  }

  // ---------------------------------------------------------------- helpers
  private hAt(x: number, y: number): number {
    const w = this.env.world;
    const ix = x < 0 ? 0 : x > w.width - 1 ? w.width - 1 : Math.round(x);
    const iy = y < 0 ? 0 : y > w.height_ - 1 ? w.height_ - 1 : Math.round(y);
    return topY(w, iy * w.width + ix);
  }

  // Pull ranks at the edge of a lake or the map back onto the same bank as their centre.
  // The simulation constrains the centre alone. Keep each scatter offset on walkable ground.
  private onLand(x: number, y: number): boolean {
    const w = this.env.world, tx = Math.round(x), ty = Math.round(y);
    return tx >= 0 && ty >= 0 && tx < w.width && ty < w.height_ && w.biome[ty * w.width + tx] > Biome.Lake;
  }

  private keepOnBank(p: { x: number; y: number }, rs: Reg, r: Regiment): void {
    if (this.onLand(p.x, p.y)) return;
    const dry = this.onLand(rs.cx, rs.cy);
    const x = dry ? rs.cx : r.x, y = dry ? rs.cy : r.y;
    let lo = 0, hi = 1;
    const dx = p.x - x, dy = p.y - y;
    for (let j = 0; j < 5; j++) {
      const mid = (lo + hi) * 0.5;
      if (this.onLand(x + dx * mid, y + dy * mid)) lo = mid;
      else hi = mid;
    }
    p.x = x + dx * lo;
    p.y = y + dy * lo;
  }

  private figsFor(mpf: number, info: KindInfo, men: number): number {
    const size = info.mounted ? info.per * 1.45 : info.per;
    return men <= 1 ? Number(men > 0) : Math.max(2, Math.ceil(men / (mpf * size)));
  }

  private makeBat(b: Battle): Bat {
    let used = 0;
    for (const s of this.states.values()) for (const r of s.regs.values()) used += r.cap;
    const limit = Math.max(80, Math.min(MAX_BATTLE_FIGS, MAX_TOTAL_FIGS - used));
    let maxStart = 1;
    for (const r of b.regiments) maxStart = Math.max(maxStart, r.startMen, r.men);
    // Small campaign regiments should fill their ranks too. Keep the ratio
    // continuous so adding one recruit never halves the visible formation.
    let mpf = Math.max(1, maxStart / FIGS_PER_BIG_REGIMENT, Math.sqrt(maxStart) * 0.3);
    for (let guard = 0; guard < 60; guard++) {
      let total = 0;
      for (const r of b.regiments) total += this.figsFor(mpf, formationFor(r.age, r.kind), Math.max(r.startMen, r.men, 1));
      if (total <= limit) break;
      mpf = Math.ceil(mpf * 1.15) + 1;
    }
    const bat: Bat = { id: b.id, stamp: 0, regs: new Map(), mpf, seen: new Int32Array(64), seenN: 0, seenPtr: 0, view: 0 };
    return bat;
  }

  private makeReg(bat: Bat, r: Regiment): Reg {
    const age = clampAge(r.age);
    const info = formationFor(age, r.kind);
    const cap = this.figsFor(bat.mpf, info, Math.max(r.startMen, r.men, 1));
    const figs: Fig[] = [];
    const seed = bat.id ^ Math.imul(r.id, 0x9e3779b1);
    for (let i = 0; i < cap; i++) {
      figs.push({
        x: r.x, y: r.y, h: 0, ang: r.facing, seed: hash2(seed, i, 1), run: hash2(seed, i, 2) - 0.3,
        sx: hash2(seed, i, 3) * 2 - 1, sy: hash2(seed, i, 4) * 2 - 1, fireAt: -9,
      });
    }
    return {
      id: r.id, stamp: 0, kind: r.kind, age, info, cx: r.x, cy: r.y, face: r.facing, cf: Math.cos(r.facing), sf: Math.sin(r.facing), cvx: 0, cvy: 0, sp: 0,
      figs, alive: this.figsFor(bat.mpf, info, r.men), cap, files: 1, ranks: 1, fileSpace: info.fs, rankSpace: info.rs,
      back: 0, hitAt: -9, walkPh: hash2(seed, 5), shotAt: -9, puffT: hash2(seed, 6), dis: 0, hex: -1, rgb: [1, 1, 1],
      stale: true, first: true, bx: r.x, by: r.y, gx: r.x, gy: r.y, gAng: r.facing, cardW: 1, cardD: 1,
    };
  }

  private markSeen(bat: Bat, k: number): void {
    bat.seen[bat.seenPtr] = k;
    bat.seenPtr = (bat.seenPtr + 1) & 63;
    if (bat.seenN < 64) bat.seenN++;
  }
  private isSeen(bat: Bat, k: number): boolean {
    for (let i = 0; i < bat.seenN; i++) if (bat.seen[i] === k) return true;
    return false;
  }

  /** Formation slot `i` of a regiment (world tile coords), front rank first. */
  private slotPos(rs: Reg, i: number, out: { x: number; y: number }): void {
    const files = rs.files;
    const rank = (i / files) | 0;
    const fi = i - rank * files;
    const rowN = Math.min(files, Math.max(1, rs.alive - rank * files));
    const stagger = rs.ranks < 2 || rowN < 2 ? 0 : (rank % 2 === 1 ? 0.16 : -0.16);
    const lat = (fi - (rowN - 1) / 2 + stagger) * rs.fileSpace;
    const depth = (rank - (rs.ranks - 1) / 2) * rs.rankSpace;
    out.x = rs.cx - rs.cf * depth - rs.sf * lat;
    out.y = rs.cy - rs.sf * depth + rs.cf * lat;
  }

  private addCorpse(bid: number, x: number, y: number, rs: Reg, yaw: number): void {
    // A rewind should give the same casualties and choreography. Keep cosmetic
    // choices independent of the simulation RNG and the number of rendered frames.
    let i = 0;
    const random = () => hash2(rs.id ^ bid, rs.alive, ++i);
    const c = this.corpses[this.corpsePtr];
    this.corpsePtr = (this.corpsePtr + 1) % MAX_CORPSES;
    if (!c.on) this.corpseUsed++;
    const info = rs.info;
    c.on = true;
    c.bid = bid;
    c.x = x + (random() - 0.5) * 0.04;
    c.y = y + (random() - 0.5) * 0.04;
    c.z = this.hAt(x, y);
    c.age = rs.age;
    c.scale = info.mounted ? 0.78 : 0.83;
    if (rs.age === 0) c.v = info.mounted ? (random() < 0.55 ? 2 : 0) : random() < 0.5 ? 0 : 1;
    else if (info.wreck >= 0 && (!info.mounted || random() < 0.55)) {
      c.v = info.wreck;
      c.scale = info.wreckScale * info.size;
    } else c.v = random() < 0.5 ? 0 : 1;
    const wreck = rs.age >= 2 && c.v >= 2;
    c.yaw = -yaw + (random() - 0.5) * (wreck ? 1 : 1.6);
    c.rgb = rs.rgb;
    c.fade = -1;
    c.smoke = wreck && c.scale > 0.6 ? 6 + random() * 10 : 0;
  }

  private killOne(bat: Bat, rs: Reg, state: string): void {
    const n = rs.alive;
    if (n <= 0) return;
    let slot: number;
    const roll = hash2(rs.id, n, bat.id);
    if (state === 'melee' || state === 'charging') slot = Math.floor(roll * hash2(rs.id, n, bat.id + 1) * Math.min(n, rs.files * 2));
    else slot = Math.floor(roll * n);
    const f = rs.figs[slot];
    let x = f.x;
    let y = f.y;
    let ang = f.ang;
    if (rs.stale) {
      this.slotPos(rs, slot, tmp);
      x = tmp.x;
      y = tmp.y;
      ang = rs.face;
    }
    this.addCorpse(bat.id, x, y, rs, ang);
    // a machine does not just fall over
    if (bat.view === 2 && rs.age >= 2 && rs.info.wreck >= 0 && this.blastBudget > 0) {
      this.blastBudget--;
      const lift = floats(rs.info.gait) ? rs.info.mh : 0.08;
      this.glow.burst(x, this.hAt(x, y) + lift, y, 0.34 * rs.info.wreckScale, FLASH_TONE, rs.age >= 5 ? plasmaTone(rs.age) : FIRE_TONE, true);
    }
    const last = rs.figs[n - 1];
    rs.figs[slot] = last;
    rs.figs[n - 1] = f;
    rs.alive = n - 1;
  }

  /** The regiment nearest a point (within 2.5 tiles). */
  private nearestReg(bat: Bat, x: number, y: number): Reg | null {
    let best: Reg | null = null;
    let bd = 6.25;
    for (const rs of bat.regs.values()) {
      if (rs.alive <= 0) continue;
      const dx = rs.cx - x;
      const dy = rs.cy - y;
      const d = dx * dx + dy * dy;
      if (d < bd) {
        bd = d;
        best = rs;
      }
    }
    return best;
  }

  private spawnVolley(bat: Bat, time: number, v: Volley, elapsed: number): void {
    const seed = vkey(v);
    let index = 0;
    const random = () => hash2(seed, ++index, bat.id);
    const kindName: ProjectileKind = v.proj && PROJECTILE_KINDS.includes(v.proj) ? v.proj : 'arrow';
    // Old records only have positions. Recent ones identify the exact units
    // even if the lines have crossed since the simulation step.
    const shooter = v.fromId === undefined ? this.nearestReg(bat, v.fromX, v.fromY) : bat.regs.get(v.fromId) ?? null;
    if (shooter) shooter.shotAt = Math.max(shooter.shotAt, time - elapsed);
    if (bat.view !== 2) return;
    const target = v.toId === undefined ? this.nearestReg(bat, v.toX, v.toY) : bat.regs.get(v.toId) ?? null;
    const root = Math.sqrt(Math.max(1, v.count));
    const lobbed = !shooter || shooter.kind === 'archers';
    const count = (k: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(root * k)));
    let n: number;
    let spread: number;
    switch (kindName) {
      case 'bullet': n = count(1.6, 5, 24); spread = 1.2; break;
      case 'shell': n = count(0.4, 2, 7); spread = 1.3; break;
      case 'rocket': n = count(0.55, 3, 10); spread = 1.3; break;
      case 'laser': n = count(0.75, 3, 14); spread = 1; break;
      case 'plasma': n = count(0.55, 3, 10); spread = 1; break;
      default: n = count(1.5, 4, 36); spread = 1.4;
    }
    for (let k = 0; k < n; k++) {
      const ex = v.toX + (random() - 0.5) * spread;
      const ez = v.toY + (random() - 0.5) * spread;
      let sx = v.fromX + (random() - 0.5) * 0.8;
      let sz = v.fromY + (random() - 0.5) * 0.8;
      let sy = this.hAt(sx, sz) + 0.2;
      let fig: Fig | null = null;
      // Use the ranks on screen for a new event. Older events reconstructed
      // on a seek must keep their original departure point.
      if (shooter && shooter.alive > 0 && !shooter.stale && elapsed <= STEP_SECONDS) {
        const front = Math.min(shooter.alive, Math.max(1, shooter.files * 2));
        fig = shooter.figs[(random() * front) | 0];
        const d = Math.hypot(ex - fig.x, ez - fig.y) || 1;
        sx = fig.x + ((ex - fig.x) / d) * shooter.info.mf;
        sz = fig.y + ((ez - fig.y) / d) * shooter.info.mf;
        sy = fig.h + shooter.info.mh;
      }
      const a = this.newShot(kindName, shooter, sx, sy, sz, ex, ez, target);
      if (!a) return;
      a.heavy = lobbed && (kindName === 'shell' || kindName === 'rocket' || kindName === 'plasma');
      const dist = a.dist;
      switch (kindName) {
        case 'bullet':
          a.t = -random() * 0.7;
          a.T = Math.max(0.1, dist / 13);
          a.apex = 0.015;
          break;
        case 'shell':
          a.t = -random() * 0.5;
          a.T = lobbed ? 0.95 + random() * 0.3 + dist * 0.04 : Math.max(0.16, dist / 10);
          a.apex = lobbed ? Math.min(3, 0.7 + 0.28 * dist) * (0.9 + random() * 0.2) : 0.05 + dist * 0.015;
          break;
        case 'rocket':
          a.t = -k * 0.07 - random() * 0.08;
          a.T = lobbed ? 0.85 + random() * 0.25 + dist * 0.04 : Math.max(0.3, dist / 6.5);
          a.apex = lobbed ? Math.min(2.2, 0.45 + 0.2 * dist) * (0.8 + random() * 0.4) : 0.1 + random() * 0.12;
          break;
        case 'laser':
          a.t = -random() * 0.6;
          a.T = 0.3;
          a.apex = 0;
          break;
        case 'plasma':
          a.t = -random() * 0.55;
          a.T = Math.max(0.28, dist / (lobbed ? 5 : 7));
          a.apex = lobbed ? Math.min(1.8, 0.4 + 0.14 * dist) : 0.05;
          break;
        default:
          a.t = -random() * 0.3;
          a.T = 0.7 + random() * 0.4;
          a.ey = this.hAt(ex, ez) + 0.08;
          a.apex = Math.min(1.4, 0.22 + 0.17 * dist) * (0.85 + random() * 0.3);
      }
      if (elapsed > 0) {
        a.t += elapsed;
        a.launched = a.t >= 0;
        if (a.t >= a.T) {
          a.on = false;
          this.shotUsed--;
          continue;
        }
      }
      if (fig) fig.fireAt = time - a.t;
    }
  }

  /** Takes a free shot from the pool and aims it; the caller sets its timing and arc. */
  private newShot(
    k: ProjectileKind, shooter: Reg | null, sx: number, sy: number, sz: number, ex: number, ez: number, target: Reg | null,
  ): Shot | undefined {
    const a = this.shots[this.freeShot()];
    if (!a) return undefined;
    this.shotUsed++;
    a.on = true;
    a.bid = this.fieldId;
    a.kind = k;
    a.age = shooter ? shooter.age : 0;
    a.sx = sx;
    a.sz = sz;
    a.sy = sy;
    a.ex = ex;
    a.ez = ez;
    // aimed at the height of what it is shooting: fliers and titans are hit high up
    const high = target && (floats(target.info.gait) || target.info.mh > 0.5) ? target.info.mh : 0.1;
    a.ey = this.hAt(ex, ez) + high;
    a.dist = Math.max(0.2, Math.hypot(ex - sx, ez - sz));
    a.yaw = -Math.atan2(ez - sz, ex - sx);
    const c = shooter ? shooter.rgb : WHITE_LIN;
    const peak = Math.max(c[0], c[1], c[2], 0.01);
    a.r = 0.14 + (c[0] / peak) * 0.86;
    a.g = 0.14 + (c[1] / peak) * 0.86;
    a.b = 0.14 + (c[2] / peak) * 0.86;
    a.launched = false;
    a.trail = 0;
    a.heavy = false;
    return a;
  }

  private shotPtr = 0;
  private freeShot(): number {
    if (this.shotUsed === MAX_SHOTS) return MAX_SHOTS;
    for (let i = 0; i < MAX_SHOTS; i++) {
      const j = (this.shotPtr + i) % MAX_SHOTS;
      if (!this.shots[j].on) {
        this.shotPtr = (j + 1) % MAX_SHOTS;
        return j;
      }
    }
    return MAX_SHOTS; // out of range -> undefined
  }

  /** Close-quarters fire between engaged regiments of the gunpowder-and-after ages. */
  private crossfire(rs: Reg, target: Reg): void {
    const age = rs.age;
    const shellers = (rs.kind === 'cavalry' || rs.kind === 'archers') && age <= 4;
    const k: ProjectileKind = shellers ? 'shell' : age <= 3 ? 'bullet' : age === 4 ? 'laser' : rs.kind === 'infantry' || rs.kind === 'guard' ? 'laser' : 'plasma';
    const n = k === 'shell' || k === 'plasma' ? 1 : 3;
    for (let i = 0; i < n; i++) {
      const f = rs.figs[(Math.random() * Math.min(rs.alive, rs.files * 2)) | 0];
      const t = target.figs[(Math.random() * target.alive) | 0];
      if (!f || !t) return;
      const d = Math.hypot(t.x - f.x, t.y - f.y) || 1;
      const reach = Math.min(rs.info.mf, d * 0.5);
      const a = this.newShot(
        k, rs, f.x + ((t.x - f.x) / d) * reach, f.h + rs.info.mh, f.y + ((t.y - f.y) / d) * reach,
        t.x + (Math.random() - 0.5) * 0.12, t.y + (Math.random() - 0.5) * 0.12, target,
      );
      if (!a) return;
      a.t = -i * 0.07;
      a.T = k === 'laser' ? 0.22 : Math.max(0.1, a.dist / (k === 'bullet' ? 11 : 7));
      a.apex = 0.02;
      f.fireAt = this.time - a.t;
    }
  }

  // ---------------------------------------------------------------- per frame
  /** A seek is a discontinuity. Never carry a future casualty or effect back in time. */
  rewind(id: number): void {
    this.states.delete(id);
    for (const c of this.corpses) if (c.on && c.bid === id) {
      c.on = false;
      this.corpseUsed--;
    }
    this.clearShots(id);
    this.glow.clear();
  }

  private clearShots(id: number): void {
    for (const shot of this.shots) if (shot.on && shot.bid === id) {
      shot.on = false;
      this.shotUsed--;
    }
  }

  update(dt: number, time: number, rig: CameraRig, fields: readonly Battle[], usesSteps: boolean): void {
    const world = this.env.world;
    if (fields.length === 0 && this.states.size === 0 && this.shotUsed === 0 && this.corpseUsed === 0 && this.glow.live === 0) {
      if (this.hadAny) {
        this.hadAny = false;
        this.activeArmies.clear();
        this.labels.length = 0;
        this.buckets.begin();
        this.buckets.end();
        this.cards.begin();
        this.cards.end();
        this.glow.begin();
        this.glow.end();
      }
      return;
    }
    this.hadAny = true;
    this.time = time;
    this.stamp++;
    const stamp = this.stamp;
    this.buckets.begin();
    this.cards.begin();
    this.glow.begin();
    this.activeArmies.clear();
    this.puffBudget = 4;
    this.blastBudget = 3;
    const cards = rig.zoom <= CARD_ZOOM_MAX;
    this.cardZoom = rig.zoom;
    const halfW = rig.wd / rig.ps / 2;
    const halfH = rig.hd / rig.ps / 2;
    let nl = 0;

    for (const b of fields) {
      let bat = this.states.get(b.id);
      for (const s of b.sides) for (const id of s.armyIds) this.activeArmies.add(id);
      this.fieldId = b.id;
      // Only allocate figures for visible fields. Panning into a battle starts at its current strength.
      const gy = this.hAt(b.x, b.y);
      rig.screenOffset(b.x, gy, b.y, tmp2);
      const margin = (b.radius + 2.5) * rig.ppu;
      const on = Math.abs(tmp2.x) < halfW + margin && Math.abs(tmp2.y) < halfH + margin;
      if (!on) continue;
      const entering = !cards && bat?.view !== 2;
      if (!bat) {
        bat = this.makeBat(b);
        this.states.set(b.id, bat);
      }
      bat.stamp = stamp;
      bat.view = cards ? 1 : 2;

      const dyes = battleColors(world, b);
      const sampled = (!cards && usesSteps) || b !== world.battles.get(b.id);
      // Initialise both lines before drawing either one. A fresh camera view
      // needs its targets on the first frame, even if the world is paused.
      for (const r of b.regiments) {
        let rs = bat.regs.get(r.id);
        if (!rs || rs.kind !== r.kind || rs.age !== clampAge(r.age)) {
          rs = this.makeReg(bat, r);
          bat.regs.set(r.id, rs);
        }
        rs.stamp = stamp;
      }
      for (const [id, rs] of bat.regs) if (rs.stamp !== stamp) bat.regs.delete(id);
      for (const r of b.regiments) this.stepReg(bat, bat.regs.get(r.id)!, r, dt, time, sampled, dyes[r.side]);

      // On first sight, zoom-in or seek, reconstruct just the arcs still in
      // flight. Old impacts must not flash a second time.
      if (entering && this.shotUsed) this.clearShots(b.id);
      if (b.endTick === null) {
        for (const v of b.volleys) {
          const k = vkey(v);
          if (!entering && this.isSeen(bat, k)) continue;
          this.markSeen(bat, k);
          const elapsed = entering ? Math.max(0, b.step - v.step) * STEP_SECONDS : 0;
          if (elapsed < 2.5) this.spawnVolley(bat, time, v, elapsed);
        }
      }

      let lb = this.labels[nl];
      if (!lb) this.labels[nl] = lb = { battle: b, text: '', x: 0, wy: 0, z: 0 };
      nl++;
      lb.battle = b;
      lb.text = '⚔ ' + b.name;
      lb.x = b.x;
      lb.z = b.y;
      lb.wy = gy + (cards ? 0.45 : 1.15);
    }
    this.labels.length = nl;

    // battles that vanished: their dead sink away
    for (const [id, bat] of this.states) {
      if (bat.stamp === stamp) continue;
      this.states.delete(id);
      for (const c of this.corpses) if (c.on && c.bid === id && c.fade < 0) c.fade = 0;
    }

    this.drawCorpses(dt, cards);
    this.drawShots(dt, cards);
    this.glow.step(dt, cards);
    this.buckets.end();
    this.cards.end();
    this.glow.end();
  }

  private stepReg(bat: Bat, rs: Reg, r: Regiment, dt: number, time: number, sampled: boolean, hex: number): void {
    if (hex !== rs.hex) {
      rs.hex = hex;
      rs.rgb = lin3(hexRGB(hex));
    }
    // smoothed centre & facing
    const dx = r.x - rs.cx;
    const dy = r.y - rs.cy;
    if (rs.first || dx * dx + dy * dy > 4 || (dt === 0 && dx * dx + dy * dy > 1e-8)) {
      rs.cx = r.x;
      rs.cy = r.y;
      rs.face = r.facing;
      rs.first = false;
      rs.cvx = rs.cvy = rs.sp = 0;
      rs.stale = true;
      rs.bx = r.x;
      rs.by = r.y;
      rs.gx = r.x;
      rs.gy = r.y;
    } else {
      const k = sampled ? 1 : 1 - Math.exp(-dt * 5.5);
      const ox = rs.cx;
      const oy = rs.cy;
      rs.cx += dx * k;
      rs.cy += dy * k;
      if (dt > 1e-4) {
        const kv = 1 - Math.exp(-dt * 6);
        rs.cvx += ((rs.cx - ox) / dt - rs.cvx) * kv;
        rs.cvy += ((rs.cy - oy) / dt - rs.cvy) * kv;
        rs.sp = Math.hypot(rs.cvx, rs.cvy);
      }
      rs.face += wrapPi(r.facing - rs.face) * (1 - Math.exp(-dt * (sampled ? 18 : 4.5)));
    }
    rs.cf = Math.cos(rs.face);
    rs.sf = Math.sin(rs.face);

    const st = r.state;
    // geometry
    const info = rs.info;
    const target = Math.min(rs.cap, this.figsFor(bat.mpf, info, r.men));
    if (rs.alive > target) {
      // Remove figures in their old slots, then close the gaps in the next formation.
      rs.hitAt = time;
      while (rs.alive > target) this.killOne(bat, rs, st);
    }
    const big = isBig(info);
    const spacing = info.fs * (big ? 1 : 1.38);
    const width = Math.max(spacing, r.frontage);
    const maxRanks = big ? 2 : info.mounted ? 3 : 4;
    const files = Math.max(1, Math.min(rs.alive, Math.max(Math.ceil(rs.alive / maxRanks), Math.round(width / spacing))));
    rs.files = files;
    rs.ranks = Math.max(1, Math.ceil(rs.alive / files));
    rs.fileSpace = Math.max(spacing * 0.93, Math.min(spacing * 1.25, width / files));
    rs.rankSpace = info.rs * (big ? 1 : 1.32);
    if (st === 'gone' && r.men > 0) return; // left the field alive: not drawn (its dead stay)

    if (rs.alive <= 0) return;
    const view = bat.view;
    if (view === 1) {
      rs.stale = true;
      this.drawCard(rs, r, time, dtZoom(this.cardZoom));
      return;
    }
    this.drawFigures(bat, rs, r, dt, time);
  }

  private cardZoom = 8;

  private tmpRGB: RGB = [1, 1, 1];
  private lighter(c: RGB): RGB {
    this.tmpRGB[0] = c[0] + (1 - c[0]) * 0.38;
    this.tmpRGB[1] = c[1] + (1 - c[1]) * 0.38;
    this.tmpRGB[2] = c[2] + (1 - c[2]) * 0.38;
    return this.tmpRGB;
  }

  private drawCard(rs: Reg, r: Regiment, time: number, minPx: { w: number; d: number }): void {
    const info = rs.info;
    const w0 = Math.max(rs.files * info.fs + 0.06, minPx.w);
    // loosely spaced machines must not claim a card far deeper than a block of men
    const d0 = Math.max(Math.min(rs.ranks * info.rs + 0.05, isBig(info) ? 0.85 : 9), minPx.d);
    const cx = rs.cx;
    const cz = rs.cy;
    const cs = this.cards;
    const yaw = -rs.face;
    const routing = r.state === 'routing';
    let y0 = this.hAt(cx, cz);
    const hw = w0 / 2, hd = d0 / 2;
    for (let i = 0; i < 4; i++) {
      const px = cx + rs.cf * (i & 1 ? hd : -hd) - rs.sf * (i & 2 ? hw : -hw);
      const py = cz + rs.sf * (i & 1 ? hd : -hd) + rs.cf * (i & 2 ? hw : -hw);
      const h = this.hAt(px, py);
      if (h > y0) y0 = h;
    }
    y0 += 0.05;
    if (this.highlight?.field === this.fieldId && this.highlight.regiment === r.id) {
      cs.add(0, cx, y0, cz, yaw, d0 + 0.26, 0.06, w0 + 0.26, this.gold);
    }
    if (routing) {
      // broken into three dimmed fragments
      for (let k = -1; k <= 1; k++) {
        const off = k * w0 * 0.34 + Math.sin(time * 2.1 + k * 2 + rs.id) * w0 * 0.05;
        const back = Math.sin(time * 1.7 + k * 1.3 + rs.id) * d0 * 0.2;
        const px = cx - rs.sf * off - rs.cf * back;
        const py = cz + rs.cf * off - rs.sf * back;
        const fw = w0 * 0.26;
        cs.add(0, px, y0, py, yaw, d0 * 0.72 + 0.05, 0.07, fw + 0.05, rs.rgb, 0.25);
        cs.add(1, px, y0, py, yaw, d0 * 0.72, 0.1, fw, rs.rgb, 0.55);
      }
      return;
    }
    cs.add(0, cx, y0, cz, yaw, d0 + 0.07, 0.07, w0 + 0.07, rs.rgb, 0.22);
    cs.add(1, cx, y0, cz, yaw, d0, 0.1, w0, info.mounted || r.kind === 'cavalry' || r.kind === 'horse_archers' ? this.lighter(rs.rgb) : rs.rgb, 1);
    // light strip on the front edge shows facing
    const fo = hd - 0.05;
    this.white[0] = Math.min(1, rs.rgb[0] * 0.4 + 0.6);
    this.white[1] = Math.min(1, rs.rgb[1] * 0.4 + 0.6);
    this.white[2] = Math.min(1, rs.rgb[2] * 0.4 + 0.6);
    cs.add(2, cx + rs.cf * fo, y0, cz + rs.sf * fo, yaw, 0.09, 0.115, w0 * 0.86, this.white);
    if (r.kind === 'archers' || r.kind === 'skirmishers' || r.kind === 'horse_archers') {
      // ranged units carry a dark stripe along the middle
      this.dark[0] = this.dark[1] = this.dark[2] = 0.05;
      cs.add(2, cx, y0, cz, yaw, 0.07, 0.12, w0 * 0.6, this.dark);
    }
    if (r.hasGeneral) {
      const bo = -hd + 0.1;
      this.dark[0] = 0.95; this.dark[1] = 0.78; this.dark[2] = 0.2;
      cs.add(2, cx + rs.cf * bo, y0, cz + rs.sf * bo, yaw, 0.16, 0.15, 0.16, this.dark);
    }
  }

  private drawFigures(bat: Bat, rs: Reg, r: Regiment, dt: number, time: number): void {
    const info = rs.info;
    const st = r.state;
    const bs = this.buckets;
    const fb = this.unitBuckets(rs.age, rs.kind);
    const gait = info.gait;
    const mo = MOTION[gait];
    const big = isBig(info);
    const files = rs.files;
    const alive = rs.alive;
    const snap = rs.stale;
    rs.stale = false;

    // target regiment (direction of the fight)
    let tdx = rs.cf;
    let tdy = rs.sf;
    let tdist = 99;
    if (r.targetId !== null) {
      const t = bat.regs.get(r.targetId);
      if (t) {
        const ddx = t.cx - rs.cx;
        const ddy = t.cy - rs.cy;
        tdist = Math.hypot(ddx, ddy);
        if (tdist > 1e-3) {
          tdx = ddx / tdist;
          tdy = ddy / tdist;
        }
      }
    }
    const routing = st === 'routing';
    const pursuing = st === 'pursuing';
    const charging = st === 'charging';
    const melee = st === 'melee';
    const shooting = st === 'shooting';
    // formation looseness
    const dTarget = routing ? 1 : pursuing ? 0.5 : charging ? 0.14 : info.loose;
    rs.dis += (dTarget - rs.dis) * (1 - Math.exp(-dt * (routing ? 1.6 : 1.1)));
    const dis = rs.dis;
    // walking
    const marching = st === 'advancing' || st === 'deploying';
    const walking = marching ? rs.sp > 0.02 : charging || routing || pursuing;
    const freq = routing ? 5.8 : charging ? 4.8 : pursuing ? 4.2 : st === 'deploying' ? 2.0 : 2.3;
    if (walking) rs.walkPh += dt * freq * mo.stride;
    const lean = (routing ? 0.22 : charging ? 0.3 : pursuing ? 0.16 : walking ? 0.05 : 0) * mo.lean;
    const bobAmp = (routing ? 0.04 : charging ? 0.036 : pursuing ? 0.03 : 0.022) * mo.bob;
    // Keep the front ranks either side of their contact point, even in deep formations.
    const front = (rs.ranks - 1) * 0.5 * rs.rankSpace;
    const gap = (big ? 0.22 : info.mounted ? 0.13 : 0.07);
    const inContact = (melee || charging || shooting || pursuing) && tdist < front * 2 + gap * 2 + 0.12;
    const shift = inContact ? Math.max(0, front + gap - tdist * 0.46) : 0;
    rs.back += (shift - rs.back) * (snap ? 1 : 1 - Math.exp(-dt * (shift > rs.back ? 18 : 6)));
    const back = rs.back;
    const hitAge = time - rs.hitAt;
    const recoil = hitAge >= 0 && hitAge < 0.29 ? Math.sin(Math.PI * hitAge / 0.29) : 0;
    // Standstill, moving, and retreat headings all use the same movement convention.
    let fdx = rs.cf;
    let fdy = rs.sf;
    if (rs.sp > 0.04) {
      fdx = rs.cvx / rs.sp;
      fdy = rs.cvy / rs.sp;
    } else if (r.targetId !== null) {
      fdx = -tdx;
      fdy = -tdy;
    }
    const fleeAng = Math.atan2(fdy, fdx);
    const kh = 1 - Math.exp(-dt * 20);
    const kt = 1 - Math.exp(-dt * mo.turn);
    const wobble = big ? 0.35 : 1;
    const reach = info.reach;
    const tShotBase = time - rs.shotAt;
    const rgb = rs.rgb;
    const wob = rs.walkPh;
    const airborne = floats(gait);
    const drawScale = info.size * (big ? 0.92 : info.mounted ? 0.78 : 0.83);

    for (let i = 0; i < alive; i++) {
      const f = rs.figs[i];
      const rank = (i / files) | 0;
      this.slotPos(rs, i, tmp);
      let tx = tmp.x - rs.cf * back;
      let ty = tmp.y - rs.sf * back;
      if (dis > 0.01) {
        tx += (f.sx * dis * 0.55 * (0.6 + info.loose) + fdx * dis * f.run * 0.8) * mo.scatter;
        ty += (f.sy * dis * 0.55 * (0.6 + info.loose) + fdy * dis * f.run * 0.8) * mo.scatter;
      }
      // animation
      let pose = 0;
      let bob = 0;
      let ox = 0;
      let oy = 0;
      let lunge = 0;
      let tilt = 0;
      if (walking) {
        const cyc = wob + f.seed * 0.35;
        pose = frac(cyc) < 0.5 ? 1 : 0;
        bob = Math.abs(Math.sin(cyc * Math.PI * 2)) * bobAmp;
      } else {
        // idle shuffle
        const s = time * 0.8 + f.seed * 40;
        ox = Math.sin(s) * 0.004;
        oy = Math.cos(s * 1.3) * 0.004;
      }
      if (melee) {
        if (rank < reach && (rank === 0 || f.seed < 0.65)) {
          // Anticipation, a short contact pose, then a longer recovery. Each figure
          // has its own cadence so the line moves in ripples, with space to recoil.
          const u = frac(time * (0.82 + f.seed * 0.42) + f.seed * 7 + rank * 0.13);
          const pull = u < 0.2 ? u * 5 : u < 0.3 ? (0.3 - u) * 10 : 0;
          const thrust = u < 0.2 || u > 0.61 ? 0 : u < 0.31 ? (u - 0.2) / 0.11 : (0.61 - u) / 0.3;
          const beat = thrust - 0.45 * pull;
          pose = u >= 0.23 && u < (big ? 0.4 : 0.52) ? 2 : pull > 0.4 ? 1 : 0;
          lunge = beat * (rank === 0 ? 0.082 : 0.04) * mo.lunge;
          tilt = beat * 0.18 * mo.lean;
        } else {
          // rear ranks jostle
          ox += Math.sin(time * 9 + f.seed * 50) * 0.012 * mo.lunge;
          oy += Math.cos(time * 8 + f.seed * 40) * 0.012 * mo.lunge;
          pose = 0;
        }
      } else if (shooting) {
        const ts = tShotBase - f.seed * 0.35;
        pose = ts > 0 && ts < (big ? 0.2 : 0.5) ? 2 : 0;
        bob = 0;
      } else if (charging && rank === 0 && tdist < 1.8) {
        pose = frac(wob * 0.7 + f.seed) < 0.55 ? 2 : 1;
      }
      if (!routing) {
        const since = time - f.fireAt;
        if (since >= 0 && since < 0.16) pose = 2;
      }
      if (floats(gait)) {
        // fliers hang in the air, drifting; spinning blades and swarms flicker between their two shapes
        if (gait !== 'hover' && pose !== 2) pose = frac(time * (gait === 'swarm' ? 5 : 9) + f.seed * 3) < 0.5 ? 0 : 1;
        const sway = gait === 'hover' ? 1.8 : 2.6;
        bob = 0.012 + (Math.sin(time * sway + f.seed * 25) + 1) * (gait === 'swarm' ? 0.03 : gait === 'hover' && info.mh < 0.5 ? 0.008 : 0.02);
        const drift = gait === 'swarm' ? 0.05 : info.mh > 0.3 ? 0.022 : 0.004;
        ox += Math.sin(time * 1.3 + f.seed * 60) * drift;
        oy += Math.cos(time * 1.1 + f.seed * 47) * drift;
      }
      if (recoil && rank < 2 && f.seed < 0.7 && !routing) {
        tilt -= recoil * 0.24 * mo.lean;
        lunge -= recoil * 0.07 * mo.lunge;
        if (recoil > 0.72) pose = 0;
      }
      if (lunge !== 0) {
        ox += tdx * lunge;
        oy += tdy * lunge;
      }
      tx += ox;
      ty += oy;
      // lagged position: lines ripple instead of sliding as rigid blocks
      if (snap) {
        f.x = tx;
        f.y = ty;
        if (!airborne) this.keepOnBank(f, rs, r);
        f.h = this.hAt(f.x, f.y);
      } else {
        const kf = 1 - Math.exp(-dt * ((melee ? 12 : 6) + f.seed * 5));
        f.x += (tx - f.x) * kf;
        f.y += (ty - f.y) * kf;
        if (!airborne) this.keepOnBank(f, rs, r);
        const ground = this.hAt(f.x, f.y);
        f.h = Math.max(ground, f.h + (ground - f.h) * kh);
      }
      // heading
      let ha = rs.face;
      if (routing) ha = fleeAng + ((f.seed - 0.5) * 1.8 + Math.sin(time * 3 + f.seed * 20) * 0.25) * wobble;
      else if (pursuing) ha = rs.face + (f.seed - 0.5) * 0.5 * wobble;
      else if (melee || shooting || charging) ha = Math.atan2(tdy, tdx) + (f.seed - 0.5) * 0.25 * wobble;
      else ha = rs.face + Math.sin(time * 0.6 + f.seed * 30) * 0.06 * wobble;
      f.ang += wrapPi(ha - f.ang) * (snap ? 1 : kt);
      const scale = drawScale * (0.955 + 0.09 * f.seed);
      bs.putPitch(fb[pose], f.x, f.h + bob, f.y, -f.ang, -lean - tilt, scale, rgb);
    }

    // A gold base stays with the selected figures even when their line breaks
    // up. Reuse a single instanced card layer at the terrain height beneath them.
    if (this.highlight?.field === this.fieldId && this.highlight.regiment === r.id) {
      const width = Math.min(rs.fileSpace, 0.46);
      const depth = Math.min(rs.rankSpace, 0.5);
      for (let i = 0; i < rs.alive; i++) {
        const f = rs.figs[i];
        this.cards.add(0, f.x, this.hAt(f.x, f.y) + 0.016, f.y, -rs.face, depth, 0.013, width, this.gold);
      }
    }

    // banner just behind the front rank
    const bk = 1 - Math.exp(-dt * 7);
    // men carry it just behind the front rank; among big machines it stands clear to the rear
    const depthB = back + (big ? front + 0.32 : Math.min(front, rs.rankSpace * 1.2));
    const latB = big ? -0.18 : 0;
    const btx = rs.cx - rs.cf * depthB - rs.sf * latB;
    const bty = rs.cy - rs.sf * depthB + rs.cf * latB;
    if (snap) {
      rs.bx = btx;
      rs.by = bty;
    } else {
      rs.bx += (btx - rs.bx) * bk;
      rs.by += (bty - rs.by) * bk;
    }
    if (!airborne && !this.onLand(rs.bx, rs.by)) {
      rs.bx = rs.figs[0].x;
      rs.by = rs.figs[0].y;
    }
    const bh = this.hAt(rs.bx, rs.by);
    bs.putPitch(this.buckets.get('regiment_banner', 0, rs.age), rs.bx, bh, rs.by, -rs.face + Math.sin(time * 1.7 + rs.id) * 0.06, routing ? (rs.age === 0 ? -0.45 : -0.22) : Math.sin(time * 2.2 + rs.id) * 0.04, 0.87, rgb);

    // the general rides behind the line
    if (r.hasGeneral) {
      const depthG = front + Math.min(0.52, 1.7 * rs.rankSpace) + 0.12 + back;
      const gtx = rs.cx - rs.cf * depthG - rs.sf * 0.22;
      const gty = rs.cy - rs.sf * depthG + rs.cf * 0.22;
      if (snap) {
        rs.gx = gtx;
        rs.gy = gty;
      } else {
        const kg = 1 - Math.exp(-dt * 3.5);
        rs.gx += (gtx - rs.gx) * kg;
        rs.gy += (gty - rs.gy) * kg;
      }
      if (!airborne && !this.onLand(rs.gx, rs.gy)) {
        rs.gx = rs.figs[alive - 1].x;
        rs.gy = rs.figs[alive - 1].y;
      }
      rs.gAng += wrapPi((routing ? fleeAng : rs.face) - rs.gAng) * (snap ? 1 : kt);
      const gGait = GENERAL_GAIT[rs.age];
      let gp = 0;
      let gb = 0;
      if (walking) {
        const cyc = wob * 0.9;
        gp = gGait === 'hover' || frac(cyc) < 0.5 ? 1 : 0;
        gb = Math.abs(Math.sin(cyc * Math.PI * 2)) * bobAmp;
      } else if (melee || charging) gp = Math.sin(time * 3 + rs.id) > 0.3 ? 2 : 0;
      if (gGait === 'hover') gb = 0.015 + (Math.sin(time * 1.8 + rs.id) + 1) * 0.012;
      const gLean = rs.age >= 2 ? 0 : lean * 0.5;
      bs.putPitch(this.generalBuckets(rs.age)[gp], rs.gx, this.hAt(rs.gx, rs.gy) + gb, rs.gy, -rs.gAng, -gLean, 0.93, rgb);
    }

    // clash feedback & dust (rate limited)
    rs.puffT -= dt;
    if (dt > 0 && rs.puffT <= 0 && this.puffBudget > 0 && this.env.fx.load() < 0.6) {
      if (melee) {
        rs.puffT = 0.35 + Math.random() * 0.55;
        const lat = (Math.random() - 0.5) * files * rs.fileSpace * 0.9;
        const fo = front + 0.1 - back;
        const px = rs.cx + tdx * fo - tdy * lat;
        const py = rs.cy + tdy * fo + tdx * lat;
        // from the Modern age on, a close fight is a firefight rather than a clash of steel
        const t = rs.age >= 2 && r.targetId !== null ? bat.regs.get(r.targetId) : undefined;
        if (t && t.alive > 0 && !t.stale) this.crossfire(rs, t);
        this.env.fx.puff(px, py, this.hAt(px, py), rs.age < 2 && Math.random() < 0.7 ? 'spark' : 'dust');
        this.puffBudget--;
      } else if (floats(gait)) rs.puffT = 0.5;
      else if (routing || charging || pursuing) {
        rs.puffT = 0.22 + Math.random() * 0.35;
        const f = rs.figs[(Math.random() * alive) | 0];
        this.env.fx.puff(f.x, f.y, f.h, 'kick');
        this.puffBudget--;
      } else rs.puffT = 0.5;
    }
  }

  private drawCorpses(dt: number, cards: boolean): void {
    if (this.corpseUsed === 0) return;
    const bs = this.buckets;
    for (let i = 0; i < MAX_CORPSES; i++) {
      const c = this.corpses[i];
      if (!c.on) continue;
      let sink = 0;
      let sc = c.scale;
      if (c.fade >= 0) {
        c.fade += dt;
        if (c.fade >= CORPSE_FADE) {
          c.on = false;
          this.corpseUsed--;
          continue;
        }
        const u = c.fade / CORPSE_FADE;
        sink = u * 0.07;
        sc *= 1 - u * 0.5;
      }
      if (cards) continue;
      bs.putPitch(bs.get('corpse', c.v, c.age), c.x, c.z + 0.012 - sink, c.y, c.yaw, 0, sc, c.rgb);
      if (c.smoke > 0 && c.fade < 0) {
        c.smoke -= dt;
        if (Math.random() < dt * 2.6 && this.glow.load < 0.55) {
          this.glow.bit(
            c.x + (Math.random() - 0.5) * 0.12, c.z + 0.18, c.y + (Math.random() - 0.5) * 0.12, 0.9 + Math.random() * 0.8,
            0.05, 0.13, c.smoke > 8 && Math.random() < 0.25 ? EMBER_TONE : SMOKE_TONE, 0.05, 0.26 + Math.random() * 0.14, 0.02,
          );
        }
      }
    }
  }

  private drawShots(dt: number, cards: boolean): void {
    if (this.shotUsed === 0) return;
    for (let i = 0; i < MAX_SHOTS; i++) {
      const a = this.shots[i];
      if (!a.on) continue;
      a.t += dt;
      if (a.t < 0) continue;
      if (!a.launched) {
        a.launched = true;
        if (!cards) this.launchFx(a);
      }
      const u = a.t / a.T;
      if (u >= 1) {
        a.on = false;
        this.shotUsed--;
        if (!cards) this.impactFx(a);
        continue;
      }
      if (cards) continue;
      if (a.kind === 'laser') {
        this.drawBeam(a, u);
        continue;
      }
      const x = a.sx + (a.ex - a.sx) * u;
      const z = a.sz + (a.ez - a.sz) * u;
      const y = a.sy + (a.ey - a.sy) * u + a.apex * 4 * u * (1 - u);
      const dydu = a.ey - a.sy + a.apex * 4 * (1 - 2 * u);
      const pitch = Math.atan2(dydu, a.dist);
      const bs = this.buckets;
      if (a.kind === 'arrow') {
        bs.putPitch(bs.get('arrow', 0), x, y, z, a.yaw, pitch, Math.min(0.85, Math.max(0.46, 18 / this.cardZoom)), WHITE_LIN);
        continue;
      }
      const scale = SHOT_SIZE[a.kind][a.heavy ? 1 : 0];
      bs.putPitch(bs.get('projectile', PROJECTILE_KINDS.indexOf(a.kind), a.age), x, y, z, a.yaw, pitch, scale, WHITE_LIN);
      if (a.kind === 'rocket' || a.kind === 'plasma' || (a.kind === 'shell' && a.heavy)) {
        a.trail -= dt;
        if (a.trail <= 0 && this.glow.load < 0.8) {
          if (a.kind === 'plasma') {
            a.trail = 0.03;
            this.glow.bit(x, y + 0.04, z, 0.2, a.heavy ? 0.09 : 0.055, 0.012, plasmaTone(a.age));
          } else {
            a.trail = a.kind === 'rocket' ? 0.04 : 0.09;
            this.glow.bit(x, y + 0.04, z, 0.55 + Math.random() * 0.3, 0.05, a.kind === 'rocket' ? 0.1 : 0.05, TRAIL_TONE, 0, 0.07, 0);
          }
        }
      }
    }
  }

  /** A straight beam that snaps on and thins away: the shooter's colour around a white core. */
  private drawBeam(a: Shot, u: number): void {
    const dx = a.ex - a.sx;
    const dy = a.ey - a.sy;
    const dz = a.ez - a.sz;
    const len = Math.hypot(dx, dy, dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const w = 1 - u * u * 0.7;
    const mx = a.sx + dx / 2;
    const my = a.sy + dy / 2;
    const mz = a.sz + dz / 2;
    this.glow.draw(mx, my, mz, a.yaw, pitch, len, 0.09 * w, a.r, a.g, a.b);
    // the core sits just above so it shows through the sheath
    this.glow.draw(mx, my + 0.045 * w, mz, a.yaw, pitch, len, 0.036 * w, 1, 1, 1);
  }

  private launchFx(a: Shot): void {
    const g = this.glow;
    const dx = (a.ex - a.sx) / a.dist;
    const dz = (a.ez - a.sz) / a.dist;
    switch (a.kind) {
      case 'bullet':
        if (Math.random() < 0.7) g.bit(a.sx, a.sy, a.sz, 0.07, 0.09, 0.04, FLASH_TONE);
        // black powder hangs over the Industrial firing line
        if (a.age <= 1 && g.load < 0.6) {
          g.bit(a.sx + dx * 0.08, a.sy + 0.02, a.sz + dz * 0.08, 0.9 + Math.random() * 0.9, 0.06, 0.15, POWDER_TONE, dx * 0.1, 0.07, dz * 0.1);
        }
        break;
      case 'shell':
        g.bit(a.sx, a.sy, a.sz, 0.11, a.heavy ? 0.22 : 0.16, 0.08, FLASH_TONE);
        if (g.load < 0.65) {
          for (let k = 0; k < 2; k++) {
            g.bit(a.sx, a.sy, a.sz, 0.6 + Math.random() * 0.6, 0.07, 0.17, a.age <= 1 ? POWDER_TONE : TRAIL_TONE, dx * (0.2 + k * 0.2), 0.12, dz * (0.2 + k * 0.2));
          }
        }
        break;
      case 'rocket':
        g.bit(a.sx, a.sy, a.sz, 0.12, 0.17, 0.06, FLASH_TONE);
        if (g.load < 0.65) g.bit(a.sx - dx * 0.2, a.sy - 0.05, a.sz - dz * 0.2, 1, 0.08, 0.2, TRAIL_TONE, -dx * 0.25, 0.05, -dz * 0.25);
        break;
      case 'laser':
        g.bit(a.sx, a.sy, a.sz, 0.12, 0.1, 0.03, [WHITE_LIN, [a.r, a.g, a.b]]);
        g.bit(a.ex, a.ey, a.ez, 0.2, 0.13, 0.03, [WHITE_LIN, [a.r, a.g, a.b]]);
        break;
      case 'plasma':
        g.bit(a.sx, a.sy, a.sz, 0.16, a.heavy ? 0.2 : 0.13, 0.04, plasmaTone(a.age));
        break;
      default:
        break;
    }
  }

  private impactFx(a: Shot): void {
    const g = this.glow;
    switch (a.kind) {
      case 'bullet':
        if (g.load < 0.7 && Math.random() < 0.22) g.bit(a.ex, a.ey - 0.05, a.ez, 0.25, 0.035, 0.07, DIRT_TONE, 0, 0.35, 0, 1.2);
        break;
      case 'shell':
      case 'rocket': {
        const size = a.heavy ? 0.42 : 0.24;
        g.burst(a.ex, a.ey - 0.05, a.ez, size, FLASH_TONE, FIRE_TONE, true);
        if (g.load < 0.7) {
          for (let k = 0; k < 4; k++) {
            const ang = Math.random() * TAU;
            g.bit(a.ex, a.ey, a.ez, 0.45, 0.05, 0.03, DIRT_TONE, Math.cos(ang) * 0.7, 0.9 + Math.random() * 0.7, Math.sin(ang) * 0.7, 4);
          }
        }
        break;
      }
      case 'plasma': {
        const t = plasmaTone(a.age);
        g.burst(a.ex, a.ey - 0.05, a.ez, a.heavy ? 0.4 : 0.22, t, t, false);
        break;
      }
      case 'laser':
        break;
      default:
        if (this.puffBudget > 0 && Math.random() < 0.035 && this.env.fx.load() < 0.6) {
          this.env.fx.puff(a.ex, a.ez, a.ey, 'kick');
          this.puffBudget--;
        }
    }
  }

  dispose(): void {
    this.buckets.dispose();
    this.cards.dispose();
    this.glow.dispose();
    this.states.clear();
  }
}

function vkey(v: Volley): number {
  let h = Math.imul(v.step | 0, 73856093);
  if (v.fromId !== undefined) return h ^ Math.imul(v.fromId, 19349663);
  h ^= Math.imul(Math.round(v.fromX * 8), 19349663);
  h ^= Math.imul(Math.round(v.fromY * 8), 83492791);
  h ^= Math.imul(Math.round(v.toX * 8) + 7, 0x9e3779b1);
  h ^= Math.imul(Math.round(v.toY * 8) + 13, 40503);
  return h | 0;
}

const minCard = { w: 0.5, d: 0.3 };
/** Minimum card size in tiles so it stays at least a few art pixels at far zoom. */
function dtZoom(artPx: number): { w: number; d: number } {
  const z = Math.max(1, artPx);
  minCard.w = 9 / z;
  minCard.d = 5 / z;
  return minCard;
}

// Armies, units and flames: instanced meshes per model kind/variant, smoothed positions, bobbing, facing.

import * as THREE from 'three';
import { Biome, techAgeOfEra } from '../core/constants';
import type { Army, Unit, World } from '../core/types';
import type { ModelKind, ModelLibrary } from './contract';
import { s2l, type RGB } from './palette';
import { surfaceY, floorY } from './terrain';

export interface Bucket {
  mesh: THREE.InstancedMesh;
  n: number;
  cap: number;
}

interface MState {
  x: number;
  y: number;
  h: number;
  stamp: number;
  ang: number;
}

const KIND_INDEX: Record<string, number> = {};
let kindCounter = 0;
const kindIdx = (k: string): number => (KIND_INDEX[k] ??= kindCounter++);

const WHITE: RGB = [1, 1, 1];

export interface MoverEnv {
  world: World;
  /** Armies that are fighting a tactical battle are drawn as regiments instead. */
  hideArmy?(armyId: number): boolean;
  realmColor(realmId: number | null): RGB; // sRGB
  faithColor(religionId: number | null): RGB; // sRGB
}

/** Pool of InstancedMeshes keyed by model spec. */
export class BucketSet {
  private map = new Map<number, Bucket>();
  private list: Bucket[] = [];
  constructor(
    private group: THREE.Group,
    private lib: ModelLibrary,
    private mat: THREE.Material,
  ) {}

  get(kind: ModelKind, variant: number, age = 0): Bucket {
    const v = variant % Math.max(1, this.lib.variants(kind));
    const key = (kindIdx(kind) * 8 + age) * 256 + (v & 255);
    let b = this.map.get(key);
    if (!b) {
      b = this.make(kind, v, 64, age);
      this.map.set(key, b);
      this.list.push(b);
    }
    return b;
  }

  private make(kind: ModelKind, variant: number, cap: number, age: number): Bucket {
    const geo = this.lib.get({ kind, variant, level: 1, age });
    const mesh = new THREE.InstancedMesh(geo, this.mat, cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.userData.kind = kind;
    mesh.userData.variant = variant;
    mesh.userData.age = age;
    this.group.add(mesh);
    return { mesh, n: 0, cap };
  }

  private grow(b: Bucket): void {
    const kind = b.mesh.userData.kind as ModelKind;
    const variant = b.mesh.userData.variant as number;
    const nb = this.make(kind, variant, b.cap * 2, b.mesh.userData.age as number);
    nb.mesh.instanceMatrix.array.set(b.mesh.instanceMatrix.array as Float32Array);
    (nb.mesh.instanceColor!.array as Float32Array).set(b.mesh.instanceColor!.array as Float32Array);
    this.group.remove(b.mesh);
    b.mesh.dispose();
    b.mesh = nb.mesh;
    b.cap = nb.cap;
  }

  begin(): void {
    for (const b of this.list) b.n = 0;
  }

  /** Like put() with a pitch about the model's local Z axis (positive = nose up, negative = lean forward). */
  putPitch(b: Bucket, x: number, y: number, z: number, yaw: number, pitch: number, scale: number, rgb: RGB): void {
    if (b.n >= b.cap) this.grow(b);
    const m = b.mesh.instanceMatrix.array as Float32Array;
    const o = b.n * 16;
    const c = Math.cos(yaw) * scale;
    const s = Math.sin(yaw) * scale;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    m[o] = c * cp;
    m[o + 1] = sp * scale;
    m[o + 2] = -s * cp;
    m[o + 3] = 0;
    m[o + 4] = -c * sp;
    m[o + 5] = cp * scale;
    m[o + 6] = s * sp;
    m[o + 7] = 0;
    m[o + 8] = s;
    m[o + 9] = 0;
    m[o + 10] = c;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const ca = b.mesh.instanceColor!.array as Float32Array;
    const co = b.n * 3;
    ca[co] = rgb[0];
    ca[co + 1] = rgb[1];
    ca[co + 2] = rgb[2];
    b.n++;
  }

  put(b: Bucket, x: number, y: number, z: number, yaw: number, scale: number, rgb: RGB): void {
    if (b.n >= b.cap) this.grow(b);
    const m = b.mesh.instanceMatrix.array as Float32Array;
    const o = b.n * 16;
    const c = Math.cos(yaw) * scale;
    const s = Math.sin(yaw) * scale;
    m[o] = c;
    m[o + 1] = 0;
    m[o + 2] = -s;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = scale;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = s;
    m[o + 9] = 0;
    m[o + 10] = c;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const ca = b.mesh.instanceColor!.array as Float32Array;
    const co = b.n * 3;
    ca[co] = rgb[0];
    ca[co + 1] = rgb[1];
    ca[co + 2] = rgb[2];
    b.n++;
  }

  end(): void {
    for (const b of this.list) {
      b.mesh.count = b.n;
      b.mesh.visible = b.n > 0;
      if (b.n > 0) {
        b.mesh.instanceMatrix.needsUpdate = true;
        b.mesh.instanceColor!.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    for (const b of this.list) {
      this.group.remove(b.mesh);
      b.mesh.dispose();
    }
    this.list.length = 0;
    this.map.clear();
  }
}

const lin = (c: RGB): RGB => [s2l(c[0]), s2l(c[1]), s2l(c[2])];

export class Movers {
  readonly group = new THREE.Group();
  private buckets: BucketSet;
  private armies = new Map<number, MState>();
  private units = new Map<number, MState>();
  private stamp = 0;
  private colorCache = new Map<number, { src: number; rgb: RGB }>();
  private tmpRGB: RGB = [1, 1, 1];

  constructor(
    private env: MoverEnv,
    lib: ModelLibrary,
    mat: THREE.Material,
  ) {
    this.buckets = new BucketSet(this.group, lib, mat);
  }

  private linRealm(id: number | null): RGB {
    if (id === null) return WHITE;
    const c = this.env.realmColor(id);
    const key = (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255);
    const hit = this.colorCache.get(id);
    if (hit && hit.src === key) return hit.rgb;
    const rgb = lin(c);
    this.colorCache.set(id, { src: key, rgb });
    return rgb;
  }
  private linFaith(id: number | null): RGB {
    if (id === null) return WHITE;
    const c = this.env.faithColor(id);
    const key = ((Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255)) + 0x1000000 * (id + 1);
    const hit = this.colorCache.get(-id - 10);
    if (hit && hit.src === key) return hit.rgb;
    const rgb = lin(c);
    this.colorCache.set(-id - 10, { src: key, rgb });
    return rgb;
  }

  private state(map: Map<number, MState>, id: number, px: number, py: number): MState {
    let s = map.get(id);
    if (!s) {
      s = { x: px, y: py, h: 0, stamp: this.stamp, ang: 0 };
      const w = this.env.world;
      s.h = this.heightAt(w, px, py);
      map.set(id, s);
    }
    s.stamp = this.stamp;
    return s;
  }

  private heightAt(w: World, px: number, py: number): number {
    const x = Math.max(0, Math.min(w.width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(w.height_ - 1, Math.round(py)));
    const i = y * w.width + x;
    return w.biome[i] <= Biome.Lake ? surfaceY(w, i) : floorY(w, i);
  }

  private isWaterAt(w: World, px: number, py: number): boolean {
    const x = Math.max(0, Math.min(w.width - 1, Math.round(px)));
    const y = Math.max(0, Math.min(w.height_ - 1, Math.round(py)));
    return w.biome[y * w.width + x] <= Biome.Lake;
  }

  private smooth(s: MState, px: number, py: number, dt: number): boolean {
    const dx = px - s.x;
    const dy = py - s.y;
    let moved = false;
    if (dx * dx + dy * dy > 4) {
      s.x = px;
      s.y = py;
    } else {
      const k = 1 - Math.exp(-dt * 9);
      s.x += dx * k;
      s.y += dy * k;
      moved = dx * dx + dy * dy > 0.0004;
    }
    const target = this.heightAt(this.env.world, s.x, s.y);
    s.h += (target - s.h) * (1 - Math.exp(-dt * 16));
    return moved;
  }

  update(dt: number, time: number): void {
    const w = this.env.world;
    this.stamp++;
    const bs = this.buckets;
    bs.begin();
    for (const a of w.armies.values()) this.putArmy(a, dt, time);
    for (const u of w.units.values()) this.putUnit(u, dt, time);
    bs.end();
    if ((this.stamp & 127) === 0) {
      for (const m of [this.armies, this.units]) for (const [k, v] of m) if (v.stamp !== this.stamp) m.delete(k);
    }
  }

  private ageOfArmy(w: World, a: Army): number {
    const cultureId = w.realms.get(a.realmId)?.cultureId ?? -1;
    return techAgeOfEra(w.cultures.get(cultureId)?.era ?? 0);
  }

  private putArmy(a: Army, dt: number, time: number): void {
    const w = this.env.world;
    const s = this.state(this.armies, a.id, a.px, a.py);
    const moved = this.smooth(s, a.px, a.py, dt);
    if (this.env.hideArmy?.(a.id)) return;
    const onWater = a.embarked || this.isWaterAt(w, s.x, s.y);
    const snapped = Math.round(a.facing / (Math.PI / 4)) * (Math.PI / 4);
    let x = s.x;
    let z = s.y;
    let y = s.h;
    const bs = this.buckets;
    const rgb = this.linRealm(a.realmId);
    if (onWater) {
      y += Math.sin(time * 2.2 + a.id) * 0.018;
      bs.put(bs.get('ship', a.id, this.ageOfArmy(w, a)), x, y, z, -snapped, 1, rgb);
      return;
    }
    if (a.state === 'sieging') {
      const tgt = a.targetSettlementId !== null ? w.settlements.get(a.targetSettlementId) : undefined;
      const cx = Math.round(a.x);
      const cy = Math.round(a.y);
      bs.put(bs.get('siege_camp', a.id, this.ageOfArmy(w, a)), cx, this.heightAt(w, cx, cy), cy, 0, 1, rgb);
      if (tgt) {
        const dx = tgt.x - cx;
        const dy = tgt.y - cy;
        const l = Math.hypot(dx, dy) || 1;
        x = cx + (dx / l) * 0.32;
        z = cy + (dy / l) * 0.32;
      }
    } else if (a.state === 'fighting') {
      x += Math.sin(time * 37 + a.id * 3) * 0.045;
      z += Math.cos(time * 31 + a.id) * 0.045;
      y += Math.max(0, Math.sin(time * 19 + a.id)) * 0.03;
    } else if (moved || a.pathIndex < a.path.length) {
      y += Math.abs(Math.sin(time * 9 + a.id)) * 0.028;
    }
    const sc = Math.max(0.85, Math.min(1.3, 0.75 + 0.1 * Math.log10(Math.max(10, a.soldiers))));
    bs.put(bs.get(a.isRebel ? 'army_rebel' : 'army', 0, this.ageOfArmy(w, a)), x, y, z, -snapped, sc, rgb);
  }

  private putUnit(u: Unit, dt: number, time: number): void {
    const w = this.env.world;
    const s = this.state(this.units, u.id, u.px, u.py);
    const moved = this.smooth(s, u.px, u.py, dt);
    const snapped = Math.round(u.facing / (Math.PI / 4)) * (Math.PI / 4);
    const bs = this.buckets;
    const x = s.x;
    const z = s.y;
    let y = s.h;
    let kind: ModelKind = u.kind;
    let rgb: RGB = WHITE;
    switch (u.kind) {
      case 'missionary':
        rgb = this.linFaith(u.religionId);
        break;
      case 'ship':
      case 'herd':
      case 'predator':
      case 'monster':
        rgb = u.realmId !== null ? this.linRealm(u.realmId) : WHITE;
        break;
      default:
        rgb = u.realmId !== null ? this.linRealm(u.realmId) : WHITE;
    }
    const water = this.isWaterAt(w, s.x, s.y);
    if (u.kind === 'ship' || (water && u.kind !== 'monster')) kind = 'ship';
    if (kind === 'ship') y += Math.sin(time * 2.2 + u.id) * 0.018;
    else if (moved || u.pathIndex < u.path.length) y += Math.abs(Math.sin(time * 9 + u.id * 1.7)) * (u.kind === 'monster' ? 0.02 : 0.025);
    const wildlife = kind === 'herd' || kind === 'predator' || kind === 'monster';
    const age = wildlife ? 0 : techAgeOfEra(w.cultures.get(u.cultureId ?? -1)?.era ?? 0);
    bs.put(bs.get(kind, kind === 'ship' ? u.id : u.variant, age), x, y, z, -snapped, 1, rgb);
  }

  /** Current smoothed pose for selection rings. */
  pose(type: 'army' | 'unit', id: number, out: { x: number; y: number; z: number }): boolean {
    const s = (type === 'army' ? this.armies : this.units).get(id);
    if (!s) return false;
    out.x = s.x;
    out.y = s.h;
    out.z = s.y;
    return true;
  }

  dispose(): void {
    this.buckets.dispose();
  }
}

/** Animated flames on burning tiles. */
export class Flames {
  readonly group = new THREE.Group();
  private buckets: BucketSet;
  private rgb: RGB = [1, 1, 1];
  constructor(lib: ModelLibrary, mat: THREE.Material) {
    this.buckets = new BucketSet(this.group, lib, mat);
  }
  update(world: World, tiles: Iterable<number[]>, time: number): void {
    const bs = this.buckets;
    bs.begin();
    for (const list of tiles) {
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        if (world.fire[i] === 0) continue;
        const x = i % world.width;
        const y = (i / world.width) | 0;
        const fy = floorY(world, i);
        const ph = x * 12.9898 + y * 78.233;
        const n = 0.5 + 0.5 * Math.sin(time * 11 + ph) * Math.sin(time * 7.3 + ph * 1.7);
        const sc = 0.75 + n * 0.55;
        const kind = world.fire[i] > 120 ? 2 : 1;
        for (let f = 0; f < kind; f++) {
          const ox = f === 0 ? 0 : 0.26 * (f & 1 ? 1 : -1);
          const oz = f === 0 ? 0 : -0.22;
          bs.put(bs.get('flame', (x + y + f) & 3), x + ox, fy + 0.02, y + oz, (Math.floor(time * 6 + ph) & 3) * (Math.PI / 2), sc * (f === 0 ? 1 : 0.72), this.rgb);
        }
      }
    }
    bs.end();
  }
  dispose(): void {
    this.buckets.dispose();
  }
}

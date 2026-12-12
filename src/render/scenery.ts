import * as THREE from 'three';
import type { Battle, World } from '../core/types';
import { BattlefieldClearance } from './clearance';
import type { ModelLibrary, ModelSpec } from './contract';
import { distantKey, distantModel, isPlantOrRock } from './models/distant';
import type { RGB } from './palette';
import type { ViewBounds } from './view';
import type { TownLife } from './townlife';

export interface SceneryProp extends ModelSpec {
  x: number;
  y: number;
  z: number;
  rot: number;
  scale: number;
  squash?: number;
  lot?: number;
  /** Normalized byte weights, zero for structures and tropical vegetation. */
  leaves?: number;
  frost?: number;
  tint: RGB | null;
  bright: number;
  sat: number;
}

const COS = [1, 0, -1, 0];
const SIN = [0, 1, 0, -1];
const STRIDE = 12;

/** One GPU instance stream per distinct model across the whole view. The attributes on the source
 * geometry are immutable. A growing batch replaces only its instance data and GPU binding. */
class Batch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  private data!: THREE.InstancedInterleavedBuffer;
  private environment!: THREE.InstancedBufferAttribute;
  private capacity = 0;
  private count = 0;

  constructor(readonly source: THREE.BufferGeometry, material: THREE.Material) {
    this.mesh = new THREE.Mesh(this.allocate(16), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  private allocate(capacity: number): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    for (const [name, attr] of Object.entries(this.source.attributes)) g.setAttribute(name, attr);
    g.setIndex(this.source.index);
    const next = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
    next.setUsage(THREE.DynamicDrawUsage);
    if (this.capacity) next.array.set(this.data.array);
    const environment = new THREE.InstancedBufferAttribute(new Uint8Array(capacity * 3), 3, true);
    environment.setUsage(THREE.DynamicDrawUsage);
    if (this.capacity) environment.array.set(this.environment.array);
    this.environment = environment;
    g.setAttribute('iEnvironment', environment);
    this.capacity = capacity;
    this.data = next;
    g.setAttribute('iPose', new THREE.InterleavedBufferAttribute(next, 4, 0));
    g.setAttribute('iShape', new THREE.InterleavedBufferAttribute(next, 4, 4));
    g.setAttribute('iDye', new THREE.InterleavedBufferAttribute(next, 4, 8));
    return g;
  }

  put(p: SceneryProp): number {
    if (this.count === this.capacity) {
      const old = this.mesh.geometry;
      this.mesh.geometry = this.allocate(this.capacity * 2);
      old.dispose();
    }
    const a = this.data.array;
    const o = this.count++ * STRIDE;
    a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = p.scale;
    a[o + 4] = COS[p.rot & 3]; a[o + 5] = SIN[p.rot & 3];
    a[o + 6] = p.squash ?? 1; a[o + 7] = p.bright;
    a[o + 8] = p.tint?.[0] ?? 0; a[o + 9] = p.tint?.[1] ?? 0; a[o + 10] = p.tint?.[2] ?? 0;
    a[o + 11] = p.sat;
    const slot = this.count - 1;
    const env = this.environment.array;
    env[slot * 3] = 255;
    env[slot * 3 + 1] = p.leaves ?? 0;
    env[slot * 3 + 2] = p.frost ?? 0;
    return slot;
  }

  fade(slot: number, value: number): void {
    if (this.environment.array[slot * 3] === value) return;
    this.environment.array[slot * 3] = value;
    this.environment.needsUpdate = true;
  }

  finish(): void {
    this.mesh.visible = this.count !== 0;
    this.mesh.geometry.instanceCount = this.count;
    if (this.count) {
      this.data.clearUpdateRanges();
      this.data.addUpdateRange(0, this.count * STRIDE);
      this.data.needsUpdate = true;
      this.environment.needsUpdate = true;
      this.count = 0;
    }
  }
}

export class Scenery {
  readonly group = new THREE.Group();
  private batches = new Map<THREE.BufferGeometry, Batch>();
  private distant = new Map<string, THREE.BufferGeometry>();
  private models = new WeakMap<SceneryProp, Batch>();
  private lots = new Map<number, SceneryProp>();
  private far = false;
  private clearance = new BattlefieldClearance();
  private fieldProps: { p: SceneryProp; batch: Batch; slot: number; height: number; half: number }[] = [];
  private hidden = new Set<number>();
  private pickMesh: THREE.Mesh | undefined;
  private hits: THREE.Intersection[] = [];
  private miniatures = new WeakMap<SceneryProp, Batch>();

  constructor(private lib: ModelLibrary, private mat: THREE.Material) {}

  private batch(p: SceneryProp, far: boolean): Batch {
    const cache = far ? this.miniatures : this.models;
    const cached = cache.get(p);
    if (cached) return cached;
    let source: THREE.BufferGeometry;
    if (far) {
      const key = distantKey(p);
      const model = this.distant.get(key);
      if (model) source = model;
      else {
        source = distantModel(p);
        this.distant.set(key, source);
      }
    } else source = this.lib.get(p);
    let batch = this.batches.get(source);
    if (!batch) {
      batch = new Batch(source, this.mat);
      this.group.add(batch.mesh);
      this.batches.set(source, batch);
    }
    cache.set(p, batch);
    return batch;
  }

  /** Refill only when camera or placements change. Stationary frames reuse the previous GPU buffers. */
  update(view: ViewBounds, zoom: number, chunks: SceneryProp[][], life: TownLife, nearField?: (x: number, z: number) => boolean): void {
    life.reset();
    this.fieldProps.length = 0;
    this.hidden.clear();
    this.lots.clear();
    this.far = zoom <= 8;
    for (const list of chunks) {
      for (const p of list) {
        if (p.kind === 'resource_marker' && zoom < 12) continue;
        const plant = isPlantOrRock(p.kind);
        if (!view.intersects(p.x, p.z, p.y, p.y + (plant ? 1.7 : 3), 0.58, 0.65)) continue;
        const batch = this.batch(p, zoom <= (plant ? 16 : 8));
        const slot = batch.put(p);
        if (p.lot !== undefined) this.lots.set(p.lot, p);
        if (nearField?.(p.x, p.z)) {
          const top = batch.source.boundingBox?.max.y ?? 1;
          this.fieldProps.push({ p, batch, slot, height: top * p.scale * (p.squash ?? 1), half: plant ? 0.33 : 0.59 });
        } else if (!plant && zoom >= 24) life.add(p, batch.source);
      }
    }
    for (const b of this.batches.values()) b.finish();
  }

  cutAway(world: World, yaw: number, fields: readonly Battle[]): void {
    if (!this.fieldProps.length) return;
    this.clearance.begin(world, yaw, fields);
    this.hidden.clear();
    for (const item of this.fieldProps) {
      const { p, height, half } = item;
      const value = this.clearance.opacity(p.x, p.z, p.y, height, half);
      item.batch.fade(item.slot, value);
      if (value < 128 && p.lot !== undefined) this.hidden.add(p.lot);
    }
  }

  /** Raycast one instance in its shader pose. The shared mesh never enters the scene. */
  hit(tile: number, cast: THREE.Raycaster): boolean {
    const p = this.lots.get(tile);
    if (!p || this.hidden.has(tile)) return false;
    const source = this.batch(p, this.far).source;
    const mesh = this.pickMesh ??= new THREE.Mesh(source, this.mat);
    mesh.geometry = source;
    const c = COS[p.rot & 3] * p.scale, s = SIN[p.rot & 3] * p.scale;
    mesh.matrixWorld.set(c, 0, s, p.x, 0, (p.squash ?? 1) * p.scale, 0, p.y, -s, 0, c, p.z, 0, 0, 0, 1);
    this.hits.length = 0;
    mesh.raycast(cast, this.hits);
    return this.hits.length > 0;
  }

  dispose(): void {
    this.lots.clear();
    this.hidden.clear();
    this.fieldProps.length = 0;
    this.hits.length = 0;
    this.pickMesh = undefined;
    for (const b of this.batches.values()) b.mesh.geometry.dispose();
    for (const geo of this.distant.values()) geo.dispose();
    this.batches.clear();
    this.distant.clear();
    this.group.clear();
  }
}

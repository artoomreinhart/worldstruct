import { CHUNK, HEIGHT_STEP, MAX_HEIGHT, SEA_LEVEL } from '../core/constants';
import type { World } from '../core/types';
import type { CameraRig } from './camera';
import type { RealPlace } from './realplace';
import { BASE_Y, topY } from './terrain';
import type { ViewBounds } from './view';
import type { VoxelPlace } from './voxels';

/** A small, camera-relative working set for every world size. Edits outside the view only set a bit.
 * We keep the old meshes on screen until their replacements are ready, even on a map-mode switch. */
export class ChunkStream {
  readonly live = new Set<number>();
  readonly visible: number[] = [];
  private dirty: Uint8Array;
  private tops: Float32Array;
  private bottoms: Float32Array;
  private order: Float32Array;
  private pending: number[] = [];
  get busy(): boolean { return this.pending.length > 0; }
  private lastView = '';
  private rebuild = true;
  terrainChanged = false;
  private cols: number;
  private count: number;

  constructor(
    private world: World,
    private view: ViewBounds,
    private real: RealPlace | null,
    private voxels: VoxelPlace | null,
  ) {
    this.cols = Math.ceil(world.width / CHUNK);
    this.count = this.cols * Math.ceil(world.height_ / CHUNK);
    this.dirty = new Uint8Array(this.count).fill(1);
    this.tops = new Float32Array(this.count).fill(-Infinity);
    this.bottoms = new Float32Array(this.count);
    this.order = new Float32Array(this.count);
  }

  private measure(i: number, tx: number, tz: number): void {
    const { world: w } = this;
    const right = Math.min(w.width, tx + CHUNK);
    const bottom = Math.min(w.height_, tz + CHUNK);
    const edge = !tx || !tz || right === w.width || bottom === w.height_;
    let lo = edge ? BASE_Y : MAX_HEIGHT * HEIGHT_STEP;
    let hi = -Infinity;
    // One extra row includes the foot of a neighbouring cliff, also across a chunk boundary.
    for (let z = Math.max(0, tz - 1); z < Math.min(w.height_, bottom + 1); z++) {
      const end = z * w.width + Math.min(w.width, right + 1);
      for (let j = z * w.width + Math.max(0, tx - 1); j < end; j++) {
        lo = Math.min(lo, w.height[j] * HEIGHT_STEP - 0.2);
        hi = Math.max(hi, topY(w, j));
      }
    }
    this.bottoms[i] = lo;
    this.tops[i] = hi;
  }

  private schedule(): void {
    const { dirty, visible, live, order, pending, view } = this;
    pending.length = 0;
    visible.length = 0;
    this.rebuild = false;
    for (let i = 0; i < this.count; i++) {
      const tx = (i % this.cols) * CHUNK, tz = ((i / this.cols) | 0) * CHUNK;
      const x = tx + (CHUNK - 1) / 2, z = tz + (CHUNK - 1) / 2;
      const half = CHUNK / 2 + (this.real?.chunkReach[i] ?? 0) + 1;
      const extra = Math.max(3, this.real?.chunkTops[i] ?? 0, this.voxels?.chunkTops[i] ?? 0);
      // Avoid measuring far-away chunks, including the other side of a planet-sized map.
      const max = MAX_HEIGHT * HEIGHT_STEP + extra;
      if (!view.intersects(x, z, BASE_Y, max, half, CHUNK * 2)) {
        order[i] = Infinity;
        continue;
      }
      if (this.tops[i] === -Infinity) this.measure(i, tx, tz);
      const lo = this.bottoms[i];
      const hi = this.tops[i] + extra;
      const inView = view.intersects(x, z, lo, hi, half, 1);
      if (inView) visible.push(i);
      const warm = inView || view.intersects(x, z, lo, hi, half, CHUNK * 0.48);
      if (warm && dirty[i]) {
        const priority = view.priority(x, z, Math.max(this.tops[i], SEA_LEVEL * HEIGHT_STEP));
        order[i] = (inView ? 0 : 100) + (live.has(i) ? 10 : 0) + Math.min(priority, 9);
        pending.push(i);
      } else order[i] = 0;
    }
    // Highest priority last for O(1) removal.
    pending.sort((a, b) => order[b] - order[a]);
  }

  /** Returns true if instance visibility or content needs refreshing. */
  process(rig: CameraRig, build: (i: number) => void, release: (i: number) => void): boolean {
    const key = [rig.x, rig.y, rig.lookY, rig.yaw, rig.ppu, rig.wa, rig.ha].join('/');
    const moved = key !== this.lastView;
    this.lastView = key;
    if (this.world.dirtyChunks.size) {
      for (const i of this.world.dirtyChunks) {
        if (i < 0 || i >= this.count) continue;
        this.dirty[i] = 1;
        this.tops[i] = -Infinity;
        // The far rejection uses the full legal height range. Even a new peak here is invisible.
        if (this.order[i] !== Infinity) this.rebuild = true;
      }
      this.world.dirtyChunks.clear();
    }
    this.terrainChanged = this.rebuild;
    const changed = moved || this.rebuild;
    if (changed) {
      this.schedule();
      for (const i of this.live) {
        if (this.order[i] !== Infinity) continue;
        release(i);
        this.live.delete(i);
        this.dirty[i] = 1;
      }
    }
    const { pending } = this;
    if (!pending.length) return changed;
    const first = this.order[pending[pending.length - 1]];
    const deadline = performance.now() + (first >= 100 ? 2 : first >= 10 ? 5 : this.live.size ? 10 : 22);
    let onScreen = false;
    while (pending.length) {
      const i = pending.pop()!;
      build(i);
      this.live.add(i);
      this.dirty[i] = 0;
      onScreen ||= this.order[i] < 100;
      if (performance.now() >= deadline) break;
    }
    return changed || onScreen;
  }
}

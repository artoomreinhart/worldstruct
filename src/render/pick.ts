import { Raycaster } from 'three';
import { HEIGHT_STEP, MAX_HEIGHT } from '../core/constants';
import type { TilePos, World } from '../core/types';
import { CP, SP, type CameraRig } from './camera';
import { BASE_Y, topY } from './terrain';

export interface BuildingPicker {
  hit(tile: number, cast: Raycaster): boolean;
}

/** Traverse the actual tile boundaries along the camera ray, front to back. A constant step
 * can miss a thin sliver of a cliff, and a ground-only hit can land several lots behind a roof.
 * The optional second test only checks visible buildings along this ray, never the whole scene. */
export class TerrainPicker {
  private origin = { x: 0, z: 0 };
  private cast = new Raycaster();

  constructor(private world: World, private rig: CameraRig) {}

  pick(ax: number, ay: number, buildings?: BuildingPicker): TilePos | null {
    const { rig, world: w, cast } = this;
    const start = MAX_HEIGHT * HEIGHT_STEP + (buildings ? 4 : 0);
    const end = (start - BASE_Y) / SP;
    const o = rig.groundFromScreen(ax, ay, start, this.origin);
    const dx = -Math.sin(rig.yaw) * CP, dz = -Math.cos(rig.yaw) * CP;
    const sx = dx < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1;
    const stepX = Math.abs(dx) < 1e-12 ? Infinity : 1 / Math.abs(dx);
    const stepZ = Math.abs(dz) < 1e-12 ? Infinity : 1 / Math.abs(dz);
    let x = Math.floor(o.x + 0.5), z = Math.floor(o.z + 0.5);
    let nextX = stepX === Infinity ? Infinity : (x + sx * 0.5 - o.x) / dx;
    let nextZ = stepZ === Infinity ? Infinity : (z + sz * 0.5 - o.z) / dz;
    if (buildings) {
      cast.ray.origin.set(o.x, start, o.z);
      cast.ray.direction.set(dx, -SP, dz);
    }
    for (let d = 0; d <= end; ) {
      const exit = Math.min(nextX, nextZ);
      if (x >= 0 && z >= 0 && x < w.width && z < w.height_) {
        const i = z * w.width + x;
        const above = start - exit * SP - topY(w, i);
        if (above <= 0) return { x, y: z };
        if (buildings && above <= 4 && w.structure[i]) {
          cast.near = d;
          cast.far = exit;
          if (buildings.hit(i, cast)) return { x, y: z };
        }
      }
      if (nextX === exit) { nextX += stepX; x += sx; }
      if (nextZ === exit) { nextZ += stepZ; z += sz; }
      d = exit;
    }
    return null;
  }
}

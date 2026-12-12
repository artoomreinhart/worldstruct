import { Biome } from '../core/constants';
import type { Unit, World } from '../core/types';
import type { BucketSet } from './movers';
import { ANIMALS } from './models/wildlife';
import { floorY, surfaceY } from './terrain';

// Slot offsets stay in world space so that a bend in the path doesn't swing
// the whole group round its leader. Each visible animal samples its own ground.
const SLOTS = [[0, 0], [-0.31, -0.28], [0.37, 0.22], [-0.32, 0.29], [0.28, -0.32]];
const SIZE = [1, 0.85, 0.93, 0.69, 0.82];

interface Pose {
  x: number;
  y: number;
  ang: number;
  distance: number;
  gait: number;
}

export function putWildlife(bs: BucketSet, w: World, u: Unit, pose: Pose, zoom: number, time: number | null): void {
  const herd = u.kind === 'herd';
  const species = herd ? u.variant % 6 : 6 + u.variant % 3;
  const animal = ANIMALS[species];
  if (!animal || !u.count) return;

  // A diagonal path or a terrain edit can put the leader momentarily in water.
  // In that case wade at the surface, without changing the unit into a ship.
  const home = Math.round(pose.y) * w.width + Math.round(pose.x);
  const wet = w.biome[home] <= Biome.Lake;
  const level = wet ? surfaceY(w, home) : floorY(w, home);
  if (zoom <= 8) {
    bs.put(bs.get('wild_distant', species), pose.x, level, pose.y, -pose.ang, 1, animal.coats[0]);
    return;
  }
  if (zoom < 24 && u.count >= 3 && !wet) {
    bs.put(bs.get(u.kind, u.variant), pose.x, level, pose.y, -pose.ang, 1, animal.coats[0]);
    return;
  }
  const torso = bs.get('wild_body', species);
  const head = bs.get('wild_head', species);
  const legs = bs.get('wild_leg', species);
  const count = herd ? Math.min(u.count, 2 + Math.floor(u.count / 6), SLOTS.length) : Math.min(3, u.count);
  const spin = u.id * 2.4;
  const ca = Math.cos(spin), sa = Math.sin(spin);
  const gait = time === null ? 0 : pose.gait;
  const spread = Math.max(1.18, animal.scale * 1.93);
  for (let j = 0; j < count; j++) {
    const slot = SLOTS[j];
    const x = pose.x + (slot[0] * ca - slot[1] * sa) * spread;
    const z = pose.y + (slot[0] * sa + slot[1] * ca) * spread;
    const tx = Math.round(x), ty = Math.round(z);
    if (tx < 0 || ty < 0 || tx >= w.width || ty >= w.height_) continue;
    const idx = ty * w.width + tx;
    if (j && (w.biome[idx] <= Biome.Lake || w.structure[idx] || w.fire[idx])) continue;
    const floor = j ? floorY(w, idx) : level;
    if (j && Math.abs(floor - level) > 0.38) continue;

    const seed = spin + j * 3.73;
    const idle = time === null ? 0 : Math.sin(time * 1.12 + seed);
    const grazing = time === null ? 0 : Math.max(0, Math.sin(time * 0.91 + seed * 3)) * (1 - gait);
    const yaw = -pose.ang + Math.sin(seed) * (0.48 - 0.36 * gait) + 0.07 * idle;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const scale = animal.scale * SIZE[j], v = scale / 16;
    const color = animal.coats[j % animal.coats.length];
    const step = Math.sin(pose.distance * 17 / scale + seed) * gait;
    const y = floor + v * (animal.leg + Math.abs(step) * 0.19 - (wet && !j ? 1.2 : 0));
    bs.put(torso, x, y, z, yaw, scale, color);
    const shoulder = (Math.ceil(animal.length / 2) - 1) * v;
    const offset = animal.width % 2 ? 0 : -v / 2;
    bs.putPitch(head, x + c * shoulder + s * offset, y + (animal.height - 1) * v, z - s * shoulder + c * offset,
      yaw, 0.045 * idle - animal.browse * grazing * grazing + step * 0.06, scale, color);
    for (let k = 0; k < 4; k++) {
      const dx = (-Math.floor(animal.length / 2) + (k & 1 ? animal.length - animal.girth : 0)) * v;
      const dz = (-Math.floor(animal.width / 2) + (k & 2 ? animal.width - animal.girth : 0)) * v;
      const pitch = (k === 0 || k === 3 ? 0.38 : -0.38) * step;
      bs.putPitch(legs, x + c * dx + s * dz, y, z - s * dx + c * dz, yaw, pitch, scale, color);
    }
  }
}

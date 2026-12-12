import * as THREE from 'three';
import { Biome, Structure } from '../core/constants';
import { hash2 } from '../core/rng';
import type { World } from '../core/types';
import { VoxelBuilder } from './models/builder';
import type { SceneryProp } from './scenery';

interface Lane {
  x: number; y: number; z: number; dx: number; dz: number;
  phase: number; dye: number;
}

const MAX_WALKERS = 72;
const MAX_VENTS = 32;
const COATS = [0xa03b37, 0x448496, 0xe6a246, 0x5d6f9f, 0xf4e2bb];
const RIGHT = [1, 0, -1, 0], FRONT = [0, 1, 0, -1];

function pedestrian(): THREE.BufferGeometry {
  const b = new VoxelBuilder(21);
  b.box(-1, 0, -1, 2, 1, 2, 0x432c2b);
  b.box(-1, 1, -1, 2, 2, 2, 0xe6d0a6, 1);
  b.box(-1, 3, -1, 2, 1, 2, 0xcf8d59);
  b.box(-1, 4, -1, 2, 1, 2, 0x53332b);
  return b.build();
}

/** Decorative pedestrians in the lanes and smoke from actual roof vents. No simulation entities
 * or random draws. Scenery culling also controls the list of potential emitters. */
export class TownLife {
  readonly group = new THREE.Group();
  private lanes: Lane[] = [];
  private vents: THREE.Vector3[] = [];
  private walkers: THREE.InstancedMesh;
  private haze = new THREE.MeshBasicMaterial({ color: 0xf3eee2, transparent: true, opacity: 0.38, depthWrite: false });
  private smoke = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.haze, MAX_VENTS * 3);
  private pos = new THREE.Matrix4();
  private dye = new THREE.Color();

  constructor(private world: World, material: THREE.Material) {
    this.walkers = new THREE.InstancedMesh(pedestrian(), material, MAX_WALKERS);
    for (const mesh of [this.walkers, this.smoke]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
    }
    this.smoke.renderOrder = 2;
  }

  reset(): void {
    this.lanes.length = this.vents.length = 0;
  }

  add(p: SceneryProp, geometry: THREE.BufferGeometry): void {
    if ((p.squash ?? 1) < 0.5 || p.bright < 0.5) return;
    const vent = geometry.userData.vent as THREE.Vector3 | undefined;
    const c = RIGHT[p.rot], s = FRONT[p.rot];
    if (vent && this.vents.length < MAX_VENTS && hash2(p.x, p.z, 815) < 0.64) {
      this.vents.push(new THREE.Vector3(
        p.x + (c * vent.x + s * vent.z) * p.scale, p.y + vent.y * (p.squash ?? 1) * p.scale,
        p.z + (-s * vent.x + c * vent.z) * p.scale,
      ));
    }
    if (this.lanes.length >= MAX_WALKERS || p.kind !== 'house') return;
    const phase = hash2(p.x, p.z, 423);
    const w = this.world;
    const idx = p.z * w.width + p.x;
    if (phase > (p.age ? 0.38 : 0.79) || w.river[idx] || w.owner[idx] < 0) return;
    // Keep to one edge of the lot, extending to an adjacent yard or road only when walkable.
    const endX = p.x + c, endZ = p.z - s;
    const j = endZ * w.width + endX;
    const connected = endX >= 0 && endZ >= 0 && endX < w.width && endZ < w.height_ &&
      w.height[j] === w.height[idx] && !w.river[j] && !w.fire[j] && w.biome[j] > Biome.Lake &&
      (w.road[j] || w.structure[j] === Structure.House);
    const distance = connected ? 1.5 : 0.74;
    this.lanes.push({
      x: p.x + s * 0.45 - c * 0.37, y: p.y + 0.012, z: p.z + c * 0.45 + s * 0.37,
      dx: c * distance, dz: -s * distance, phase: phase * 8, dye: COATS[Math.floor(hash2(p.x, p.z, 444) * COATS.length)],
    });
  }

  update(time: number, enabled: boolean): void {
    this.group.visible = enabled;
    if (!enabled) return;
    const m = this.pos;
    this.walkers.count = this.lanes.length;
    this.smoke.count = this.vents.length * 3;
    this.walkers.visible = this.walkers.count > 0;
    this.smoke.visible = this.smoke.count > 0;
    for (let i = 0; i < this.lanes.length; i++) {
      const l = this.lanes[i];
      const age = time * (0.22 + l.phase * 0.008) + l.phase;
      const t = Math.min(1, Math.abs((age % 2) - 1) * 1.26);
      const bob = t === 1 ? 0 : Math.abs(Math.sin(age * 33)) * 0.022;
      m.makeTranslation(l.x + t * l.dx, l.y + bob, l.z + t * l.dz);
      this.walkers.setMatrixAt(i, m);
      this.walkers.setColorAt(i, this.dye.setHex(l.dye));
    }
    for (let i = 0; i < this.vents.length; i++) {
      const v = this.vents[i];
      for (let j = 0; j < 3; j++) {
        const t = (time * 0.47 + v.x * 0.31 + v.z * 0.54 + j / 3) % 1;
        const size = (0.074 + 0.15 * t) * Math.min(1, 4 * (1 - t));
        m.makeScale(size, size * 0.85, size);
        m.setPosition(v.x + t * t * 0.31, v.y + t * 0.68, v.z - t * 0.08 + 0.025 * Math.sin(t * 9 + time));
        this.smoke.setMatrixAt(3 * i + j, m);
      }
    }
    if (this.walkers.count) {
      this.walkers.instanceMatrix.needsUpdate = true;
      this.walkers.instanceColor!.needsUpdate = true;
    }
    if (this.smoke.count) this.smoke.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.walkers, this.smoke]) { mesh.geometry.dispose(); mesh.dispose(); }
    this.haze.dispose();
    this.group.clear();
  }
}

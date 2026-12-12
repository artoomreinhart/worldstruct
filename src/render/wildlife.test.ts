import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Biome, SEA_LEVEL } from '../core/constants';
import { moverAt } from '../core/grid';
import type { Unit } from '../core/types';
import { createEmptyWorld } from '../core/world';
import { createModelLibrary } from './models';
import { Movers } from './movers';
import { topY } from './terrain';

function field() {
  const w = createEmptyWorld(5, 32, 32);
  w.biome.fill(Biome.Grassland);
  w.height.fill(SEA_LEVEL + 1);
  const u: Unit = {
    ...moverAt(12, 11), id: 13, kind: 'herd', count: 24, variant: 5, ownerModule: 'nature',
    realmId: null, cultureId: null, religionId: null, fromSettlementId: null, toSettlementId: null, targetTile: -1, ext: {},
  };
  w.units.set(u.id, u);
  const lib = createModelLibrary();
  const mat = new THREE.MeshBasicMaterial();
  const movers = new Movers({ world: w, realmColor: () => [1, 1, 1], faithColor: () => [1, 1, 1] }, lib, mat);
  function visible(kind: string): THREE.InstancedMesh | undefined {
    return movers.group.children.find(m => m.visible && m.userData.kind === kind) as THREE.InstancedMesh | undefined;
  }
  function close() { movers.dispose(); mat.dispose(); lib.dispose(); }
  return { w, u, movers, visible, close };
}

describe('wildlife detail and movement', () => {
  it('shows individuals up close, respects pack size and uses a single instance at map scale', () => {
    const { u, movers, visible, close } = field();
    for (let i = 0; i < 9; i++) {
      u.kind = i < 6 ? 'herd' : 'predator';
      u.variant = i % 6;
      u.count = i < 6 ? 24 : 1;
      movers.update(0.1, 1, 48);
      const n = i < 6 ? 5 : 1;
      expect(visible('wild_body')?.count).toBe(n);
      expect(visible('wild_head')?.count).toBe(n);
      expect(visible('wild_leg')?.count).toBe(n * 4);
      expect(visible('wild_body')?.userData.variant).toBe(i);
      movers.update(0.1, 1, 6);
      expect(visible('wild_body')).toBeUndefined();
      expect(visible('wild_distant')?.count).toBe(1);
    }
    close();
  });

  it('samples each set of feet on a slope and keeps a flooded herd out of the ship pool', () => {
    const { w, u, movers, visible, close } = field();
    for (let y = 0; y < w.height_; y++) w.height.fill(SEA_LEVEL + 2, y * w.width + 13, (y + 1) * w.width);
    movers.update(0.1, 1, 48, false);
    const feet = visible('wild_leg')!;
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    const heights = new Set<number>();
    for (let i = 0; i < feet.count; i += 4) {
      feet.getMatrixAt(i, m);
      p.set(0, feet.geometry.boundingBox!.min.y, 0).applyMatrix4(m);
      visible('wild_body')!.getMatrixAt(i / 4, m);
      const tile = Math.round(m.elements[14]) * w.width + Math.round(m.elements[12]);
      expect(p.y).toBeCloseTo(topY(w, tile), 4);
      heights.add(w.height[tile]);
    }
    expect(heights.size).toBe(2);
    w.biome.fill(Biome.Lake);
    for (const zoom of [48, 16, 6]) {
      movers.update(0.1, 1, zoom);
      expect(visible('ship')).toBeUndefined();
      expect(visible(zoom === 6 ? 'wild_distant' : 'wild_body')?.count).toBe(1);
    }
    u.kind = 'ship';
    movers.update(0.1, 1, 48);
    expect(visible('ship')?.count).toBe(1);
    close();
  });

  it('holds a still pose with motion disabled and resets height on a large jump', () => {
    const { w, u, movers, visible, close } = field();
    movers.update(0.05, 1, 48, false);
    const a = [...visible('wild_head')!.instanceMatrix.array];
    movers.update(0.05, 30, 48, false);
    expect([...visible('wild_head')!.instanceMatrix.array]).toEqual(a);
    movers.update(0.05, 31, 48, true);
    expect([...visible('wild_head')!.instanceMatrix.array]).not.toEqual(a);
    u.x = u.px = 5;
    w.height[u.y * w.width + u.x] = SEA_LEVEL + 6;
    movers.update(0.016, 32, 48);
    const pose = { x: 0, y: 0, z: 0 };
    expect(movers.pose('unit', u.id, pose)).toBe(true);
    expect(pose.y).toBeCloseTo(topY(w, u.y * w.width + u.x));
    close();
  });
});

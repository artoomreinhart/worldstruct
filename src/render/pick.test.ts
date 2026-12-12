import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Biome, HEIGHT_STEP, MAX_HEIGHT, SEA_LEVEL, Structure } from '../core/constants';
import { createEmptyWorld } from '../core/world';
import { CameraRig } from './camera';
import { createModelLibrary } from './models';
import { TerrainPicker } from './pick';
import { Scenery } from './scenery';
import { buildChunk, topY } from './terrain';
import { TownLife } from './townlife';
import { ViewBounds } from './view';

function scene() {
  const w = createEmptyWorld(7, 32, 32);
  w.biome.fill(Biome.Grassland);
  w.height.fill(SEA_LEVEL + 5);
  const rig = new CameraRig();
  rig.mapW = w.width;
  rig.mapH = w.height_;
  rig.setViewport(1280, 800, 2);
  rig.groundHeight = (x, y) => topY(w, y * w.width + x);
  rig.focus(12, 12, true);
  const picker = new TerrainPicker(w, rig);
  const screen = (x: number, y: number, z: number) => {
    const at = { x: 0, y: 0 };
    rig.screenOffset(x, y, z, at);
    return at;
  };
  return { w, rig, picker, screen };
}

describe('isometric picking', () => {
  it('round-trips screen positions over peaks, lakes, sea and the edge of the map through all rotations', () => {
    const { w, rig, picker, screen } = scene();
    for (const [biome, height] of [[Biome.Ocean, 0], [Biome.Lake, 52], [Biome.Mountain, MAX_HEIGHT]]) {
      w.height.fill(height);
      w.biome.fill(biome);
      rig.focus(13, 18, true);
      expect(rig.lookY).toBe(topY(w, 0));
      for (const yaw of [0, 0.3, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]) {
        rig.rotAnim = yaw;
        for (const zoom of [0, 5, 9]) {
          rig.setZoom(zoom);
          for (const [x, z] of [[0, 0], [5.2, 10.45], [30.51, 31.48], [13, 18]]) {
            const p = screen(x, rig.lookY, z);
            expect(picker.pick(p.x, p.y)).toEqual({ x: Math.round(x), y: Math.round(z) });
          }
        }
      }
    }
    expect(picker.pick(-100000, 0)).toBeNull();
  });

  it('hits a cliff face before the floor behind it', () => {
    const { w, rig, picker, screen } = scene();
    w.height[12 * w.width + 12] += 10;
    const p = screen(12.5, rig.lookY + 1.5, 12.4);
    expect(picker.pick(p.x, p.y)).toEqual({ x: 12, y: 12 });
  });

  it('inspects a roof from four sides, leaves brushes on the ground and drops stale hit targets', () => {
    const { w, rig, picker, screen } = scene();
    const i = 12 * w.width + 12;
    w.structure[i] = Structure.House;
    w.structureVariant[i] = 3;
    const chunk = buildChunk({ world: w, info: () => null, mode: 'terrain', sceneryAge: 2 }, 0, 0);
    const lib = createModelLibrary();
    const mat = new THREE.MeshBasicMaterial();
    const scenery = new Scenery(lib, mat);
    const life = new TownLife(w, mat);
    const view = new ViewBounds();
    const prop = chunk.props.find(p => p.lot === i)!;
    for (let turn = 0; turn < 4; turn++) {
      rig.rotAnim = turn;
      view.set(rig);
      scenery.update(view, rig.zoom, [chunk.props], life);
      const p = screen(prop.x, prop.y + 0.85, prop.z);
      const ground = picker.pick(p.x, p.y);
      expect(ground).not.toEqual({ x: 12, y: 12 });
      expect(picker.pick(p.x, p.y, scenery)).toEqual({ x: 12, y: 12 });
      scenery.update(view, rig.zoom, [], life);
      expect(picker.pick(p.x, p.y, scenery)).toEqual(ground);
    }
    scenery.dispose();
    life.dispose();
    mat.dispose();
    lib.dispose();
    chunk.terrain?.dispose();
    chunk.decor?.dispose();
  });
});

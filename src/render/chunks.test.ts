import { describe, expect, it } from 'vitest';
import { Biome, CHUNK, HEIGHT_STEP, SEA_LEVEL } from '../core/constants';
import { markAllDirty } from '../core/grid';
import { createEmptyWorld } from '../core/world';
import { CameraRig } from './camera';
import { ChunkStream } from './chunks';
import { openingView } from './opening';
import { buildChunk } from './terrain';
import { ViewBounds } from './view';

describe('streamed terrain', () => {
  it('builds the current view first, defers remote edits and releases old regions on a jump', () => {
    const w = createEmptyWorld(0, 512, 512);
    const view = new ViewBounds(), rig = new CameraRig();
    const stream = new ChunkStream(w, view, null, null);
    rig.mapW = w.width;
    rig.mapH = w.height_;
    rig.setZoom(8);
    rig.setViewport(640, 480, 2);
    rig.groundHeight = () => SEA_LEVEL * HEIGHT_STEP;
    rig.focus(24, 24, true);
    const built: number[] = [], freed: number[] = [];
    const run = () => {
      view.set(rig);
      return stream.process(rig, i => built.push(i), i => freed.push(i));
    };
    const cols = w.width / CHUNK;
    const home = 1 + cols, far = (cols + 1) * 27;
    markAllDirty(w);
    expect(run()).toBe(true);
    expect(built[0]).toBe(home);
    expect(stream.visible).toContain(home);
    expect(stream.live.size).toBeLessThan(50);
    expect(run()).toBe(false);
    built.length = 0;
    w.dirtyChunks.add(far);
    expect(run()).toBe(false);
    expect(built).toEqual([]);
    w.dirtyChunks.add(home);
    expect(run()).toBe(true);
    expect(built).toEqual([home]);
    rig.focus(440, 440, true);
    expect(run()).toBe(true);
    expect(freed).toContain(home);
    expect(stream.live.has(home)).toBe(false);
    expect(stream.visible).toContain(far);
    expect(built).toContain(far);
    rig.focus(24, 24, true);
    run();
    expect(stream.live.has(home)).toBe(true);
  });

  it('renders open sea in one indexed quad per tile with no submerged columns', () => {
    const w = createEmptyWorld(7, CHUNK * 3, CHUNK * 3);
    for (let i = 0; i < w.height.length; i++) w.height[i] = i % SEA_LEVEL;
    const chunk = buildChunk({ world: w, mode: 'terrain', info: () => null }, 1, 1);
    expect(chunk.terrain).toBeNull();
    expect(chunk.water!.index!.count).toBe(CHUNK * CHUNK * 6);
    const data = chunk.water!.getAttribute('aWater');
    expect(data.normalized).toBe(true);
    expect(data.count).toBe(4 * CHUNK * CHUNK);
    expect(data.getZ(0)).toBe(0);
    chunk.water!.dispose();
  });

  it('packs the four shoreline directions, lake flag and visible sides', () => {
    const w = createEmptyWorld(7, CHUNK * 3, CHUNK * 3);
    const i = CHUNK * w.width + CHUNK;
    w.biome[i] = Biome.Lake;
    w.height[i] = SEA_LEVEL + 1;
    for (const delta of [1, -1, w.width, -w.width]) {
      w.biome[i + delta] = Biome.Beach;
      w.height[i + delta] = SEA_LEVEL + 2;
    }
    const chunk = buildChunk({ world: w, mode: 'terrain', info: () => null }, 1, 1);
    const data = chunk.water!.getAttribute('aWater');
    expect(data.getY(0)).toBeCloseTo(1 / 3);
    expect(data.getZ(0)).toBe(1);
    const edge = buildChunk({ world: w, mode: 'terrain', info: () => null }, 0, 0);
    const side = edge.water!.getAttribute('aWater');
    expect(side.getY(0)).toBe(0);
    expect(side.getY(2)).toBeCloseTo(2 / 3);
    for (const part of [chunk, edge]) {
      part.terrain?.dispose();
      part.water?.dispose();
      part.decor?.dispose();
    }
  });

  it('opens empty worlds on land even if only one tile is an island', () => {
    const w = createEmptyWorld(7, 513, 256);
    const before = [...w.rngState];
    expect(openingView(w)).toEqual({ x: 256, y: 127.5 });
    w.biome[17 * w.width + 53] = Biome.Forest;
    expect(openingView(w)).toEqual({ x: 53, y: 17 });
    expect(w.rngState).toEqual(before);
  });
});

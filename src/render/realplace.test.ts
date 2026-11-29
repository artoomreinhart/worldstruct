import { describe, expect, it } from 'vitest';
import { Biome, HEIGHT_STEP, SEA_LEVEL, Structure } from '../core/constants';
import { NO_ANCHOR, SHAPE_SCALE, type PlaceShapes } from '../core/terrain';
import { createEmptyWorld } from '../core/world';
import { createRealPlace, type QuadSink } from './realplace';

/** A flat 32x32 meadow at 8 m per tile with one 16 x 8 m, 9 m tall building and one 6 m road. */
function place(extra: Partial<PlaceShapes> = {}) {
  const world = createEmptyWorld(1, 32, 32);
  world.height.fill(SEA_LEVEL + 1);
  world.biome.fill(Biome.Grassland);
  world.geo = { kind: 'local', lat: 50, lon: 8, metersPerTile: 8 };
  const anchor = 10 * 32 + 10;
  world.structure[anchor] = Structure.House;
  const S = SHAPE_SCALE;
  const shapes: PlaceShapes = {
    coords: Uint16Array.from([10 * S, 10 * S, 12 * S, 10 * S, 12 * S, 11 * S, 10 * S, 11 * S]),
    ringStart: Uint32Array.from([0, 4]),
    partRing: Uint32Array.from([0, 1]),
    partTop: Uint16Array.from([90]),
    partBase: Uint16Array.from([0]),
    partColor: Uint32Array.from([0]),
    partKind: Uint8Array.from([0]),
    partAnchor: Uint32Array.from([anchor]),
    covered: new Uint8Array(32 * 32),
    roadCoords: Uint16Array.from([2 * S, 20 * S, 30 * S, 20 * S]),
    roadStart: Uint32Array.from([0, 2]),
    roadWidth: Uint16Array.from([60]),
    roadKind: Uint8Array.from([0]),
    ...extra,
  };
  shapes.covered[anchor] = 1;
  world.ext.place = { streets: [], streetOf: new Uint16Array(32 * 32), houseNo: {}, names: {}, shapes };
  const real = createRealPlace(world, (w, i) => w.height[i] * HEIGHT_STEP)!;
  const collect = (cx: number, cy: number) => {
    const ys: number[] = [];
    let quads = 0;
    const sink: QuadSink = {
      quadLin(_ax, ay, _az, _bx, by, _bz, _cx, cyy, _cz, _dx, dy) {
        quads++;
        ys.push(ay, by, cyy, dy);
      },
    };
    real.build(sink, cx, cy);
    return { quads, top: ys.length ? Math.max(...ys) : 0, bottom: ys.length ? Math.min(...ys) : 0 };
  };
  return { world, real, collect, anchor, ground: (SEA_LEVEL + 1) * HEIGHT_STEP };
}

describe('real place rendering', () => {
  it('extrudes a footprint to its real height', () => {
    const { real, collect, anchor, ground } = place();
    expect(real.covers(anchor)).toBe(true);
    expect(real.hasRoads).toBe(true);
    const g = collect(0, 0); // the building's chunk (its road is in chunk row 1)
    expect(g.quads).toBeGreaterThan(8); // four walls, their window bands, a roof
    expect(g.top - ground).toBeCloseTo(9 / 8, 5); // 9 m at 8 m per tile
    expect(g.bottom).toBeCloseTo(ground, 5);
  });

  it('lays roads on the ground, tile by tile', () => {
    const { collect, ground } = place();
    const g = collect(0, 1);
    expect(g.quads).toBeGreaterThan(10);
    expect(g.top - ground).toBeLessThan(0.03);
    expect(g.bottom).toBeGreaterThan(ground);
  });

  it('drops a building when the structure it stands for is razed', () => {
    const { world, collect, anchor } = place();
    const before = collect(0, 0).quads;
    world.structure[anchor] = Structure.Ruin;
    expect(collect(0, 0).quads).toBe(0);
    world.structure[anchor] = Structure.House;
    expect(collect(0, 0).quads).toBe(before);
  });

  it('floats raised parts and keeps anchorless ones standing', () => {
    const { collect, ground } = place({ partBase: Uint16Array.from([40]), partAnchor: Uint32Array.from([NO_ANCHOR]) });
    const g = collect(0, 0);
    expect(g.bottom - ground).toBeCloseTo(4 / 8, 5);
    expect(g.top - ground).toBeCloseTo(9 / 8, 5);
  });

  it('is absent on invented worlds', () => {
    const world = createEmptyWorld(1, 32, 32);
    expect(createRealPlace(world, () => 0)).toBeNull();
  });
});

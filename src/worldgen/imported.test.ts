import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Biome, SEA_LEVEL } from '../core/constants';
import { createGame } from '../core/game';
import { builtinMap, BUILTIN_MAPS } from '../core/maps';
import { stubApi } from '../core/stub';
import { latLonToTile, parseTerrainMap, tileToLatLon } from '../core/terrain';
import { createEmptyWorld } from '../core/world';
import { install } from './index';

async function earth() {
  const map = builtinMap('earth-small')!;
  const terrain = await parseTerrainMap(new Uint8Array(readFileSync(new URL(`../../public/${map.file}`, import.meta.url))));
  const world = createEmptyWorld(7, terrain.width, terrain.rows, 'Earth');
  world.geo = terrain.geo;
  const game = createGame(world, [
    (ctx) => {
      for (const k of ['society', 'culture', 'religion', 'characters', 'politics', 'military', 'powers']) (ctx.api as any)[k] = stubApi(k);
    },
    install,
  ]);
  game.ctx.api.worldgen.generate(world, { terrain });
  return { map, terrain, world, game };
}

describe('the built-in Earth map', () => {
  it('ships every listed map at the size the list promises', async () => {
    for (const map of BUILTIN_MAPS) {
      const t = await parseTerrainMap(new Uint8Array(readFileSync(new URL(`../../public/${map.file}`, import.meta.url))));
      expect([t.width, t.rows]).toEqual([map.width, map.height]);
      expect(t.geo?.kind).toBe('miller');
    }
  });

  it('puts the continents, seas, deserts and ice where they are', async () => {
    const { world } = await earth();
    const biomeAt = (lat: number, lon: number): number => {
      const at = latLonToTile(world, lat, lon)!;
      return world.biome[Math.floor(at.y) * world.width + Math.floor(at.x)];
    };
    expect(biomeAt(30, -40)).toBe(Biome.Ocean); // mid Atlantic
    expect(biomeAt(0, -150)).toBe(Biome.Ocean); // Pacific
    expect(biomeAt(23, 12)).toBe(Biome.Desert); // Sahara
    expect(biomeAt(-25, 133)).toBe(Biome.Desert); // central Australia
    expect(biomeAt(72, -40)).toBe(Biome.Ice); // Greenland
    expect([Biome.Rainforest, Biome.Swamp]).toContain(biomeAt(-4, -64)); // Amazon
    expect([Biome.Taiga, Biome.Tundra]).toContain(biomeAt(62, 100)); // Siberia
    expect(biomeAt(47, 2)).toBeGreaterThan(Biome.Lake); // France is land
    expect(biomeAt(42, 51)).toBeLessThanOrEqual(Biome.Lake); // the Caspian is water
    expect(biomeAt(47.7, -87.5)).toBe(Biome.Lake); // Lake Superior
    expect(biomeAt(-1, 33)).toBe(Biome.Lake); // Lake Victoria
    // the Himalaya stand far above the Ganges plain
    const h = (lat: number, lon: number): number => {
      const at = latLonToTile(world, lat, lon)!;
      return world.height[Math.floor(at.y) * world.width + Math.floor(at.x)];
    };
    expect(h(28.5, 85)).toBeGreaterThan(h(25.5, 83) + 25);
    let land = 0;
    for (let i = 0; i < world.height.length; i++) if (world.height[i] >= SEA_LEVEL) land++;
    expect(land / world.height.length).toBeGreaterThan(0.25);
    expect(land / world.height.length).toBeLessThan(0.35);
  });

  it('is already what reclassify would make of it', async () => {
    const { world, game } = await earth();
    const before = Uint8Array.from(world.biome);
    game.ctx.api.worldgen.reclassify(0, 0, world.width - 1, world.height_ - 1);
    let changed = 0;
    for (let i = 0; i < before.length; i++) if (before[i] !== world.biome[i]) changed++;
    expect(changed).toBe(0);
  });

  it('converts tiles to coordinates and back', async () => {
    const { world } = await earth();
    for (const [lat, lon] of [[51.5, -0.12], [-33.87, 151.2], [35.68, 139.69], [64.1, -21.9], [-54.8, -68.3], [66, -170]]) {
      const at = latLonToTile(world, lat, lon)!;
      const back = tileToLatLon(world, at.x, at.y)!;
      expect(back.lat).toBeCloseTo(lat, 6);
      expect(back.lon).toBeCloseTo(lon, 6);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x).toBeLessThan(world.width);
    }
    const local = { geo: { kind: 'local' as const, lat: 48.85, lon: 2.35, metersPerTile: 8 }, width: 512, height_: 512 };
    const p = tileToLatLon(local, 256, 256)!;
    expect(p.lat).toBeCloseTo(48.85, 9);
    const q = latLonToTile(local, 48.86, 2.36)!;
    expect(q.y).toBeLessThan(256); // north is up
    expect(q.x).toBeGreaterThan(256); // east is right
    expect((256 - q.y) * 8).toBeCloseTo(1113.2, 0); // a hundredth of a degree of latitude
  });
});

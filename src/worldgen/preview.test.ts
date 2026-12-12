import { describe, expect, it } from 'vitest';
import { newGame, type NewGameOpts } from '../core/game';
import { applyGeneratedMap, type MapSettings } from '../core/generated';
import { serializeWorld } from '../core/save';
import { createEmptyWorld } from '../core/world';
import { SIM_MODULES } from '../modules';
import { generatePreview } from './prepare';

describe('world creation', () => {
  const settings: MapSettings = {
    seed: 0, width: 137, height: 93,
    worldgen: { layout: 'archipelago', temperature: 0.3, moisture: -0.5, landFraction: 0.42 },
  };

  it('keeps the same terrain, starting peoples and first year as a direct build', () => {
    const options: NewGameOpts = { ...settings, sandbox: true, startEra: 4, tribes: 7, name: 'Islands' };
    const preview = generatePreview(settings);
    const generated = newGame(options, SIM_MODULES);
    const fromMap = newGame({ ...options, preview }, SIM_MODULES);
    expect(fromMap.world.settlements.size).toBeGreaterThan(0);
    expect(serializeWorld(fromMap.world) === serializeWorld(generated.world)).toBe(true);
    for (let i = 0; i < 360; i++) {
      generated.step();
      fromMap.step();
    }
    expect(fromMap.errorCount + generated.errorCount).toBe(0);
    expect(serializeWorld(fromMap.world) === serializeWorld(generated.world)).toBe(true);
  });

  it('rejects stale terrain without changing the live simulation or its RNG', () => {
    const map = generatePreview(settings);
    const world = createEmptyWorld(settings.seed, settings.width, settings.height);
    const initial = serializeWorld(world);
    for (const change of [{ seed: 10 }, { width: 67 }, { height: 64 }, { worldgen: { ...settings.worldgen, moisture: 1 } }]) {
      expect(applyGeneratedMap(world, { ...settings, ...change }, map)).toBe(false);
    }
    expect(serializeWorld(world) === initial).toBe(true);
    const rng = world.rngState;
    expect(applyGeneratedMap(world, settings, map)).toBe(true);
    expect(world.rngState).toBe(rng);
    expect(world.rngState).toEqual(map.rngState);
    expect(world.height).not.toBe(map.layers.height);
  });
});

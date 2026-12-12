import { describe, expect, it } from 'vitest';
import { Biome, CHUNK, DAYS_PER_YEAR, SEA_LEVEL, Structure } from '../core/constants';
import { createEmptyWorld } from '../core/world';
import { seasonStrength, seasonWeights } from './seasons';
import { buildChunk } from './terrain';

describe('calendar colours', () => {
  it('ripens the leaves before the first frost and suppresses flicker during fast forward', () => {
    const out = { x: 0, y: 0 };
    const weights = (day: number, speed = 0) => {
      seasonWeights(out, day, speed);
      return [out.x, out.y];
    };
    expect(weights(0)).toEqual([0, 0]);
    expect(weights(105)).toEqual([0, 0]);
    expect(weights(210)).toEqual([1, 0]);
    expect(weights(310)).toEqual([0, 1]);
    expect(weights(310 + 70 * DAYS_PER_YEAR, 45)).toEqual([0, 1]);
    expect(weights(210, 360)).toEqual([0, 0]);
    expect(weights(310, Infinity)).toEqual([0, 0]);
    expect(weights(359)[1]).toBeLessThan(0.01);
    expect(seasonStrength(88)).toBe(255);
    expect(seasonStrength(225)).toBe(0);
  });

  it('masks individual grass tops and foliage, leaving cliffs, hot lands, buildings and fire alone', () => {
    const w = createEmptyWorld(7, CHUNK, CHUNK);
    w.height.fill(SEA_LEVEL + 2);
    w.biome.fill(Biome.Forest);
    w.temperature.fill(108);
    w.flora.fill(2);
    w.temperature[1] = 226;
    w.structure[2] = Structure.House;
    w.fire[3] = 10;
    w.biome[4] = Biome.Desert;
    const c = buildChunk({ world: w, mode: 'terrain', info: () => null }, 0, 0);
    const climate = c.terrain!.getAttribute('aClimate');
    const normal = c.terrain!.getAttribute('normal');
    let grass = 0;
    for (let i = 0; i < climate.count; i++) if (climate.getX(i)) {
      expect(normal.getY(i)).toBe(1);
      grass++;
    }
    expect(grass).toBe((CHUNK * CHUNK - 4) * 4);
    expect(c.props.some(p => p.kind === 'tree_oak' && p.leaves)).toBe(true);
    expect(c.props.some(p => p.kind === 'tree_pine' && p.frost && !p.leaves)).toBe(true);
    expect(c.props.find(p => p.kind === 'house')?.frost).toBeUndefined();
    expect(c.props.filter(p => Math.round(p.x) === 1 && !Math.round(p.z)).some(p => p.frost)).toBe(false);
    c.terrain?.dispose();
    c.decor?.dispose();
  });
});

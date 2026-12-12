import { describe, expect, it } from 'vitest';
import { VoxelBuilder } from './builder';
import { house, farm } from './homesteads';
import { ARCH_STYLES, createModelLibrary } from './index';

describe('homesteads', () => {
  for (const [kind, generator, periods, variants, maxTris, maxExtent] of [
    ['house', house, 6, 4, 450, 0.51],
    ['farm', farm, 1, 3, 500, 0.5],
  ] as const) {
    it(kind + ' variants are grounded, tile-sized and within geometry budgets before fitting', () => {
      const library = createModelLibrary();
      expect(library.variants(kind)).toBe(variants);
      for (const style of ARCH_STYLES) {
        for (let era = 0; era < periods; era++) {
          for (let level = 0; level <= 3; level++) {
            for (let variant = 0; variant < variants; variant++) {
              const label = [kind, style, era, level, variant].join('/');
              const builder = new VoxelBuilder(16, 9);
              generator(builder, { style, era, level, variant });
              const g = builder.build();
              const { min, max } = g.boundingBox!;
              expect(min.y, label).toBe(0);
              expect(max.y, label).toBeGreaterThan(0.25);
              expect(Math.max(-min.x, -min.z, max.x, max.z), label).toBeLessThanOrEqual(maxExtent);
              expect(g.index!.count / 3, label).toBeLessThanOrEqual(maxTris);
              expect(g.index!.count, label).toBeGreaterThan(36);
              g.dispose();
            }
          }
        }
      }
    });
  }

  it('caches identical houses and keeps their era and silhouette distinct', () => {
    const lib = createModelLibrary();
    const spec = { kind: 'house', style: 'timber', level: 2, era: 0, variant: 1 } as const;
    const hut = lib.get(spec);
    expect(lib.get({ ...spec })).toBe(hut);
    const town = lib.get({ ...spec, era: 4 });
    expect(town.boundingBox!.max.y).toBeGreaterThan(hut.boundingBox!.max.y);
    expect(lib.get({ ...spec, variant: 3 })).not.toBe(hut);
    lib.dispose();
  });
});

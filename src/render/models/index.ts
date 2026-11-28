// Procedural voxel model library.
//   builder.ts     VoxelBuilder: integer-voxel boxes + decals -> BufferGeometry (position/normal/color/tint)
//   shapes.ts      roofs, discs/domes/cones, fences, palisades, decal helpers, tiny people
//   animals.ts     tiny voxel animals and props
//   kit.ts, kits.ts, styles/*.ts   the eight architecture kits (hall/tower/ring/finial/temple)
//   structures.ts, civic.ts, landmarks.ts   structure generators;  flora.ts, movers.ts   props and movers

import * as THREE from 'three';
import type { ArchStyle } from '../../core/types';
import type { ModelKind, ModelLibrary, ModelSpec } from '../contract';
import { VoxelBuilder } from './builder';
import type { Gen } from './kit';
import { STRUCT_GENS } from './structures';
import { FLORA_GENS } from './flora';
import { MOVER_GENS } from './movers';
import { BATTLE_GENS, BATTLE_VARIANTS } from './battle';

export const ARCH_STYLES: ArchStyle[] = ['timber', 'stone', 'adobe', 'marble', 'pagoda', 'yurt', 'jungle', 'nordic'];

const GENS: Partial<Record<ModelKind, Gen>> = { ...STRUCT_GENS, ...FLORA_GENS, ...MOVER_GENS, ...BATTLE_GENS };

/** Kinds whose look depends on the architecture style and level. */
const STYLED = new Set<ModelKind>([
  'house', 'farm', 'pasture', 'lumber_camp', 'mine', 'dock', 'market', 'workshop', 'granary', 'shrine', 'temple', 'palace',
  'fort', 'barracks', 'library', 'monument', 'tomb', 'tower', 'holy_site', 'ruin',
]);
/** Kinds that change with level (structures that grow). */
const LEVELLED = new Set<ModelKind>([
  'house', 'farm', 'pasture', 'lumber_camp', 'mine', 'dock', 'market', 'workshop', 'granary', 'shrine', 'temple', 'palace',
  'fort', 'barracks', 'library', 'tower', 'holy_site',
]);

/** Number of distinct shape variants per kind (default 1). */
const VARIANTS: Partial<Record<ModelKind, number>> = {
  house: 2, farm: 3, pasture: 3, monument: 6, tomb: 3, ruin: 3,
  tree_oak: 4, tree_pine: 4, tree_palm: 3, tree_jungle: 3, tree_savanna: 3, tree_dead: 3, cactus: 3, bush: 3, reeds: 3,
  rock: 4, boulder_snow: 3, resource_marker: 16,
  ...BATTLE_VARIANTS,
  ship: 2, herd: 6, predator: 3, monster: 2, banner: 2, flame: 3,
};

function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function fallbackGeometry(): THREE.BufferGeometry {
  const b = new VoxelBuilder(16, 7);
  b.box(-3, 0, -3, 6, 6, 6, 0xb04a8a);
  return b.build();
}

/** Safety net: shrink uniformly if anything pokes noticeably outside the tile footprint. */
function fitFootprint(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const bb = g.boundingBox!;
  const ext = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z));
  if (ext > 0.52) {
    const f = 0.5 / ext;
    g.scale(f, f, f);
    g.computeBoundingBox();
    g.computeBoundingSphere();
  }
  return g;
}

export function createModelLibrary(): ModelLibrary {
  const cache = new Map<string, THREE.BufferGeometry>();
  const variantsOf = (kind: ModelKind): number => VARIANTS[kind] ?? 1;

  return {
    get(spec: ModelSpec): THREE.BufferGeometry {
      const kind = (spec && spec.kind) as ModelKind;
      const style: ArchStyle = ARCH_STYLES.includes(spec?.style as ArchStyle) ? (spec.style as ArchStyle) : 'timber';
      let level = Number.isFinite(spec?.level) ? Math.round(spec.level as number) : 0;
      level = Math.max(0, Math.min(3, level));
      const nv = variantsOf(kind);
      let variant = Number.isFinite(spec?.variant) ? Math.round(spec.variant as number) : 0;
      variant = ((variant % nv) + nv) % nv;
      // normalise irrelevant dimensions so equivalent specs share one geometry
      const st = STYLED.has(kind) ? style : 'timber';
      const lv = LEVELLED.has(kind) ? level : 0;
      const key = `${kind}|${st}|${lv}|${variant}`;
      let g = cache.get(key);
      if (!g) {
        try {
          const gen = GENS[kind];
          if (!gen) throw new Error(`no generator for ${String(kind)}`);
          const b = new VoxelBuilder(16, strHash(key) & 0xffff);
          gen(b, { style: st, level: lv, variant });
          g = fitFootprint(b.build());
        } catch (e) {
          console.error('model build failed', key, e);
          g = fallbackGeometry();
        }
        cache.set(key, g);
      }
      return g;
    },
    variants: variantsOf,
  };
}

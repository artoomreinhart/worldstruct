import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import type { ModelKind } from '../../contract';
import { VoxelBuilder } from '../builder';
import { ARCH_STYLES, createModelLibrary } from '../index';
import { ERA_BUILDING_GENS } from './buildings';

const STRUCTURES: ModelKind[] = [
  'house', 'farm', 'pasture', 'lumber_camp', 'mine', 'dock', 'market', 'workshop', 'granary', 'shrine', 'temple', 'palace',
  'fort', 'barracks', 'library', 'monument', 'tomb', 'tower', 'holy_site', 'ruin',
];
const VEHICLES: ModelKind[] = ['settler', 'caravan', 'missionary', 'refugee', 'pilgrim', 'ship'];
const KINDS: ModelKind[] = [...STRUCTURES, 'banner', ...VEHICLES];
/** Kinds whose shape is picked by variant, not level. */
const UNLEVELLED = new Set<ModelKind>(['monument', 'tomb', 'ruin', 'banner', ...VEHICLES]);
const AGES = [1, 2, 3, 4, 5];

// Triangle budgets. The heaviest classic structure is about 960; houses get a tighter cap because a big
// city can have hundreds of houses visible at once.
const MAX_TRIS = 1000;
const MAX_HOUSE_TRIS = 750;
const MAX_HOUSE_AVERAGE = 420;

const lib = createModelLibrary();
const levelsOf = (kind: ModelKind): number[] => (UNLEVELLED.has(kind) ? [1] : [0, 1, 2, 3]);

/** Build straight from the generator, without the library's fallback box or shrink-to-fit safety nets. */
function raw(kind: ModelKind, age: number, level: number, variant: number): THREE.BufferGeometry {
  const b = new VoxelBuilder(16, 5);
  ERA_BUILDING_GENS[kind]!(b, { style: 'timber', level, variant, age });
  return b.build();
}

const trisOf = (g: THREE.BufferGeometry): number => (g.index?.count ?? g.getAttribute('position').count) / 3;

/** Shape-and-colour fingerprint that ignores the per-build colour jitter. */
function signature(g: THREE.BufferGeometry): string {
  const p = g.getAttribute('position').array;
  const t = g.getAttribute('tint').array;
  let h = 2166136261;
  for (let i = 0; i < p.length; i++) h = Math.imul(h ^ Math.round(p[i] * 256), 16777619);
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ Math.round(t[i] * 100), 16777619);
  return `${p.length}:${h >>> 0}`;
}

describe('era buildings and civilian vehicles', () => {
  it('has a generator for every structure, the banner and every civilian mover', () => {
    for (const kind of KINDS) expect(ERA_BUILDING_GENS[kind], kind).toBeTypeOf('function');
  });

  for (const age of AGES) {
    it(`age ${age}: every kind, level and variant is non-empty, inside its tile and within budget`, () => {
      const bad: string[] = [];
      for (const kind of KINDS) {
        for (const level of levelsOf(kind)) {
          for (let variant = 0; variant < lib.variants(kind); variant++) {
            const label = `${kind} L${level} v${variant}`;
            const g = raw(kind, age, level, variant);
            const tris = trisOf(g);
            if (tris < 20) bad.push(`${label}: only ${tris} triangles`);
            if (tris > (kind === 'house' ? MAX_HOUSE_TRIS : MAX_TRIS)) bad.push(`${label}: ${tris} triangles`);
            const bb = g.boundingBox!;
            // decals sit a hair proud of their wall
            const side = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z);
            if (side > 0.515) bad.push(`${label}: reaches ${side.toFixed(3)} from the tile centre`);
            if (bb.min.y < -0.001) bad.push(`${label}: dips to y=${bb.min.y.toFixed(3)}`);
            if (bb.max.y > 2.25) bad.push(`${label}: ${bb.max.y.toFixed(3)} tall`);
            const tint = g.getAttribute('tint');
            expect(tint.count).toBe(g.getAttribute('position').count);
            expect(g.getAttribute('color').count).toBe(tint.count);
          }
        }
      }
      expect(bad).toEqual([]);
    });
  }

  it('keeps a tinted accent so ownership stays readable', () => {
    // farmland, industry and wrecks take a neutral tint in the renderer, so they need no accent
    const exempt = new Set<ModelKind>(['ruin', 'mine', 'tomb', 'granary', 'lumber_camp', 'dock', 'farm', 'pasture', 'workshop']);
    const bad: string[] = [];
    for (const age of AGES) {
      for (const kind of KINDS) {
        if (exempt.has(kind)) continue;
        // across all levels and variants, most models of a kind must show the owner's colour
        let total = 0, tinted = 0;
        for (const level of levelsOf(kind)) {
          for (let variant = 0; variant < lib.variants(kind); variant++) {
            total++;
            const tint = raw(kind, age, level, variant).getAttribute('tint');
            for (let i = 0; i < tint.count; i++) if (tint.getX(i) > 0.5) { tinted++; break; }
          }
        }
        if (tinted < total / 2) bad.push(`age ${age} ${kind}: ${tinted}/${total} tinted`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('makes every age look different from every other', () => {
    for (const kind of KINDS) {
      for (const level of levelsOf(kind)) {
        const sigs = AGES.map((age) => signature(raw(kind, age, level, 0)));
        expect(new Set(sigs).size, `${kind} L${level}`).toBe(AGES.length);
      }
    }
  });

  it('gives each level and house variant its own shape', () => {
    for (const age of AGES) {
      for (const kind of STRUCTURES.filter((k) => !UNLEVELLED.has(k) && k !== 'barracks' && k !== 'temple')) {
        const sigs = [0, 1, 2, 3].map((level) => signature(raw(kind, age, level, 0)));
        expect(new Set(sigs).size, `age ${age} ${kind}`).toBeGreaterThanOrEqual(3);
      }
      const houses = [0, 1, 2, 3].flatMap((level) => [0, 1, 2, 3].map((v) => signature(raw('house', age, level, v))));
      expect(new Set(houses).size, `age ${age} houses`).toBe(16);
      for (const kind of ['monument', 'tomb', 'ruin'] as ModelKind[]) {
        const n = lib.variants(kind);
        const sigs = Array.from({ length: n }, (_, v) => signature(raw(kind, age, 1, v)));
        expect(new Set(sigs).size, `age ${age} ${kind}`).toBe(n);
      }
      expect(signature(raw('ship', age, 1, 0))).not.toBe(signature(raw('ship', age, 1, 1)));
    }
  });

  it('grows houses into a taller skyline with level and age', () => {
    const top = (age: number, level: number): number =>
      Math.max(...[0, 1, 2, 3].map(v => raw('house', age, level, v).boundingBox!.max.y));
    for (const age of AGES) {
      for (let level = 1; level < 4; level++) expect(top(age, level), `age ${age} L${level}`).toBeGreaterThan(top(age, level - 1));
      expect(top(age, 3), `age ${age} skyline`).toBeGreaterThan(1.4);
    }
  });

  it('keeps the average house cheap', () => {
    for (const age of AGES) {
      const all = [0, 1, 2, 3].flatMap((level) => [0, 1, 2, 3].map((v) => trisOf(raw('house', age, level, v))));
      expect(all.reduce((s, n) => s + n, 0) / all.length, `age ${age}`).toBeLessThanOrEqual(MAX_HOUSE_AVERAGE);
    }
  });

  it('is what the model library serves for later ages, while age 0 stays classic', () => {
    for (const kind of KINDS) {
      const classic = lib.get({ kind, style: ARCH_STYLES[1], level: 2 });
      for (const age of AGES) {
        const g = lib.get({ kind, style: ARCH_STYLES[1], level: 2, age });
        expect(signature(g), `${kind} age ${age}`).not.toBe(signature(classic));
      }
    }
  });
});

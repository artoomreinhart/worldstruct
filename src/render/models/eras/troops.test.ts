import { describe, expect, it } from 'vitest';
import { PROJECTILE_KINDS, TECH_AGE_NAMES } from '../../../core/constants';
import type { ModelKind } from '../../contract';
import { VoxelBuilder } from '../builder';
import { CORPSE_VARIANTS } from '../battle';
import { createModelLibrary } from '../index';
import { ERA_TROOP_GENS } from './troops';

const AGES = TECH_AGE_NAMES.map((_, i) => i).slice(1);
const SOLDIERS: ModelKind[] = [
  'soldier_infantry', 'soldier_spear', 'soldier_archer', 'soldier_skirmisher', 'soldier_cavalry',
  'soldier_horse_archer', 'soldier_guard', 'soldier_general',
];

interface Built {
  verts: number;
  maxSide: number;
  minY: number;
  maxY: number;
  tintShare: number;
  overlaps: string[];
  signature: string;
}

/** Runs a generator straight into a builder, so the library's shrink-to-footprint safety net cannot hide a fault. */
function build(kind: ModelKind, age: number, variant: number): Built {
  const gen = ERA_TROOP_GENS[kind];
  if (!gen) throw new Error(`no era generator for ${kind}`);
  const b = new VoxelBuilder(16, 11);
  const boxes: number[][] = [];
  const raw = b.box.bind(b);
  b.box = (x, y, z, w, h, d, color, tint) => {
    boxes.push([x, y, z, w, h, d].map(Math.round));
    return raw(x, y, z, w, h, d, color, tint);
  };
  gen(b, { style: 'timber', level: 0, variant, age });
  const g = b.build();
  const pos = g.getAttribute('position');
  const tint = g.getAttribute('tint');
  const box = g.boundingBox!;
  let tinted = 0;
  for (let i = 0; i < tint.count; i++) if (tint.getX(i) >= 0.4) tinted++;
  // two boxes sharing volume would z-fight where their faces coincide
  const overlaps: string[] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i];
      const q = boxes[j];
      if ([0, 1, 2].every((k) => p[k] < q[k] + q[k + 3] && q[k] < p[k] + p[k + 3])) overlaps.push(`[${p}] x [${q}]`);
    }
  }
  return {
    verts: g.index?.count ?? pos.count,
    maxSide: Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)),
    minY: box.min.y,
    maxY: box.max.y,
    tintShare: tinted / Math.max(1, tint.count),
    overlaps,
    signature: [pos, g.getAttribute('color'), tint].map((a) => Array.from(a.array).join(',')).join('|'),
  };
}

function check(label: string, m: Built, budget: number, height: number): void {
  expect(m.verts, `${label}: empty`).toBeGreaterThan(0);
  expect(m.verts, `${label}: over the vertex budget`).toBeLessThanOrEqual(budget);
  expect(m.maxSide, `${label}: outside the tile footprint`).toBeLessThanOrEqual(0.5 + 1e-6);
  expect(m.minY, `${label}: below the ground`).toBeGreaterThanOrEqual(-1e-6);
  expect(m.maxY, `${label}: too tall`).toBeLessThanOrEqual(height);
  expect(m.overlaps, `${label}: overlapping boxes`).toEqual([]);
}

/** Thousands of these are instanced at once, so each has a ceiling. */
const BUDGET: Partial<Record<ModelKind, number>> = {
  soldier_infantry: 720, soldier_spear: 900, soldier_archer: 1200, soldier_skirmisher: 840, soldier_cavalry: 1500,
  soldier_horse_archer: 1200, soldier_guard: 1320, soldier_general: 1500,
};

describe('later-age troop models', () => {
  it('builds every unit for every age and pose', () => {
    for (const kind of SOLDIERS) {
      for (const age of AGES) {
        const poses = [0, 1, 2].map((pose) => {
          const m = build(kind, age, pose);
          check(`${kind} age ${age} pose ${pose}`, m, BUDGET[kind]!, 1.3);
          expect(m.tintShare, `${kind} age ${age} pose ${pose}: the realm colour barely shows`).toBeGreaterThan(0.08);
          return m.signature;
        });
        expect(poses[2], `${kind} age ${age}: attacking looks like standing`).not.toBe(poses[0]);
        expect(poses[1], `${kind} age ${age}: moving looks like standing`).not.toBe(poses[0]);
      }
    }
  });

  it('gives each age its own unit looks', () => {
    for (const kind of SOLDIERS) {
      const looks = new Set(AGES.map((age) => build(kind, age, 0).signature));
      expect(looks.size, kind).toBe(AGES.length);
    }
  });

  it('builds the strategic-map pieces and standards', () => {
    for (const age of AGES) {
      for (const [kind, budget] of [['army', 3600], ['army_rebel', 3000], ['siege_camp', 3000], ['regiment_banner', 480]] as const) {
        const m = build(kind, age, 0);
        check(`${kind} age ${age}`, m, budget, 1.3);
        expect(m.tintShare, `${kind} age ${age}: the realm colour barely shows`).toBeGreaterThan(kind === 'army_rebel' ? 0.02 : 0.05);
      }
    }
  });

  it('builds every corpse and wreck', () => {
    for (const age of AGES) {
      for (let v = 0; v < CORPSE_VARIANTS; v++) check(`corpse age ${age} v${v}`, build('corpse', age, v), 960, 0.5);
    }
  });

  it('builds every projectile at every age', () => {
    for (let age = 0; age < TECH_AGE_NAMES.length; age++) {
      const looks = new Set<string>();
      PROJECTILE_KINDS.forEach((name, v) => {
        const m = build('projectile', age, v);
        check(`projectile ${name} age ${age}`, m, 270, 0.25);
        looks.add(m.signature);
      });
      expect(looks.size).toBe(PROJECTILE_KINDS.length);
    }
  });

  it('is what the model library hands out for later ages', () => {
    const lib = createModelLibrary();
    expect(lib.variants('projectile')).toBe(PROJECTILE_KINDS.length);
    expect(lib.variants('corpse')).toBe(CORPSE_VARIANTS);
    for (const kind of SOLDIERS) {
      const classic = lib.get({ kind, variant: 0 });
      for (const age of AGES) {
        const g = lib.get({ kind, variant: 0, age });
        expect(g).not.toBe(classic);
        expect(g.index?.count ?? g.getAttribute('position').count).toBe(build(kind, age, 0).verts);
      }
    }
    // classic figures are untouched by the extra corpse variants
    for (let v = 0; v < CORPSE_VARIANTS; v++) expect(lib.get({ kind: 'corpse', variant: v }).getAttribute('position').count).toBeGreaterThan(0);
  });
});

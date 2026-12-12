// Structures and civilian movers for tech ages 1..5.
//   buildingsKit.ts        shared parts (faces, rings, lattices, props)
//   buildingsIndustrial / Modern / Info / Fusion / Stellar.ts   one complete structure set per age
//   vehicles.ts            settlers, caravans, missionaries, refugees, pilgrims and ships per age
import type { ModelKind } from '../../contract';
import type { Gen } from '../kit';
import { FUSION } from './buildingsFusion';
import { INDUSTRIAL } from './buildingsIndustrial';
import { INFORMATION } from './buildingsInfo';
import type { EraSet, VehicleSet } from './buildingsKit';
import { MODERN } from './buildingsModern';
import { STELLAR } from './buildingsStellar';
import { terrace } from './terraces';
import { VEHICLES } from './vehicles';

/** Indexed by tech age - 1 (Industrial .. Stellar). */
const SETS: EraSet[] = [INDUSTRIAL, MODERN, INFORMATION, FUSION, STELLAR];

export const ERA_BUILDING_GENS: Partial<Record<ModelKind, Gen>> = {};

function register<K extends ModelKind>(sets: Record<K, Gen>[]): void {
  for (const kind of Object.keys(sets[0]) as K[]) {
    ERA_BUILDING_GENS[kind] = (b, a) => kind === 'house' && a.variant >= 2 ? terrace(b, a)
      : sets[Math.max(0, Math.min(sets.length - 1, (a.age ?? 1) - 1))][kind](b, a);
  }
}

register<keyof EraSet>(SETS);
register<keyof VehicleSet>(VEHICLES);

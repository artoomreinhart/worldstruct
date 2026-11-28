import { Rng } from './rng';
import type { World } from './types';

export const SAVE_VERSION = 1;

/** Allocate an empty world: all-ocean tile layers, no entities. worldgen.generate fills the terrain. */
export function createEmptyWorld(seed: number, width: number, height: number, name = 'New World'): World {
  const n = width * height;
  const owner = new Int32Array(n);
  owner.fill(-1);
  return {
    saveVersion: SAVE_VERSION,
    seed,
    name,
    width,
    height_: height,
    tick: 0,
    nextId: 1,
    rngState: Rng.seedState(seed),
    height: new Uint8Array(n),
    biome: new Uint8Array(n),
    flora: new Uint8Array(n),
    resource: new Uint8Array(n),
    fertility: new Uint8Array(n),
    temperature: new Uint8Array(n),
    moisture: new Uint8Array(n),
    river: new Uint8Array(n),
    road: new Uint8Array(n),
    structure: new Uint8Array(n),
    structureVariant: new Uint8Array(n),
    owner,
    fire: new Uint8Array(n),
    dirtyChunks: new Set(),
    settlements: new Map(),
    realms: new Map(),
    characters: new Map(),
    dynasties: new Map(),
    cultures: new Map(),
    religions: new Map(),
    armies: new Map(),
    units: new Map(),
    wars: new Map(),
    battles: new Map(),
    chronicle: [],
    divine: { power: 100, maxPower: 200, sandbox: false, miracles: 0, wraths: 0 },
    ext: {},
  };
}

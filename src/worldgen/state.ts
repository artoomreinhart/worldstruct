// Persistent nature state (world.ext.nature, plain data) + non-persistent runtime caches.

import type { World } from '../core/types';

export interface DroughtRecord {
  /** bounding box for the reclassify after restore */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  untilTick: number;
  /** flat [tileIndex, removedMoisture, ...] */
  cells: number[];
}

export interface NatureState {
  nextDisasterTick: number;
  droughts: DroughtRecord[];
  /** Count of disasters so far (stats). */
  disasterCount: number;
}

export function natureState(world: World): NatureState {
  let st = world.ext.nature as NatureState | undefined;
  if (!st) {
    st = { nextDisasterTick: -1, droughts: [], disasterCount: 0 };
    world.ext.nature = st;
  }
  if (!Array.isArray(st.droughts)) st.droughts = [];
  if (typeof st.nextDisasterTick !== 'number') st.nextDisasterTick = -1;
  if (typeof st.disasterCount !== 'number') st.disasterCount = 0;
  return st;
}

/** Runtime caches, rebuilt on 'worldReady'. */
export interface NatureRuntime {
  landCount: number;
  /** tile -> tick of last fire damage call (rate limit) */
  lastDamage: Map<number, number>;
}

export function newRuntime(): NatureRuntime {
  return { landCount: 0, lastDamage: new Map() };
}

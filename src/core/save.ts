// Generic save/load: World is plain data + Maps + Sets + typed arrays, tagged during JSON encoding.

import type { CameraState, MapMode } from './api';
import { MAX_HEIGHT, MOUNTAIN_LEVEL, SEA_LEVEL, SNOW_LEVEL } from './constants';
import { markAllDirty } from './grid';
import type { World } from './types';
import { SAVE_VERSION } from './world';

const TYPED: Record<string, any> = {
  Uint8Array,
  Int8Array,
  Uint16Array,
  Int16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
};

function toB64(bytes: Uint8Array): string {
  let s = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Run-length encode bytes as (count, value) pairs — tile layers compress extremely well. */
function rle(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length * 2);
  let offset = 0;
  for (let i = 0; i < bytes.length; ) {
    const v = bytes[i];
    let n = 1;
    while (n < 255 && i + n < bytes.length && bytes[i + n] === v) n++;
    out[offset++] = n;
    out[offset++] = v;
    i += n;
  }
  return out.subarray(0, offset);
}

function unrle(data: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let o = 0;
  for (let i = 0; i < data.length; i += 2) {
    out.fill(data[i + 1], o, o + data[i]);
    o += data[i];
  }
  return out;
}

export function serializeWorld(world: World): string {
  return JSON.stringify(world, (_key, value) => {
    if (value instanceof Map) return { $t: 'Map', v: [...value.entries()] };
    if (value instanceof Set) return { $t: 'Set', v: [...value.values()] };
    if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
      const ta = value as Uint8Array;
      const bytes = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength);
      return { $t: ta.constructor.name, n: bytes.length, v: toB64(rle(bytes)) };
    }
    if (value === Infinity) return { $t: 'Inf' };
    return value;
  });
}

/**
 * Version 1 worlds used a shallower height scale (sea 8, mountains 20, snow 25, max 31). Stretch their
 * terrain onto the current one so coastlines, mountains and snow caps stay where they were.
 */
function upgradeHeights(world: World): void {
  const from = [0, 8, 20, 25, 31];
  const to = [0, SEA_LEVEL, MOUNTAIN_LEVEL, SNOW_LEVEL, MAX_HEIGHT - 12];
  for (let i = 0; i < world.height.length; i++) {
    const h = world.height[i];
    let k = 0;
    while (k < from.length - 2 && h >= from[k + 1]) k++;
    world.height[i] = Math.round(to[k] + ((h - from[k]) * (to[k + 1] - to[k])) / (from[k + 1] - from[k]));
  }
  world.saveVersion = 2;
}

export function deserializeWorld(json: string): World {
  const world = JSON.parse(json, (_key, value) => {
    if (value && typeof value === 'object' && typeof value.$t === 'string') {
      if (value.$t === 'Map') return new Map(value.v);
      if (value.$t === 'Set') return new Set(value.v);
      if (value.$t === 'Inf') return Infinity;
      const Ctor = TYPED[value.$t];
      if (Ctor) {
        const bytes = unrle(fromB64(value.v), value.n);
        return new Ctor(bytes.buffer, 0, bytes.length / Ctor.BYTES_PER_ELEMENT);
      }
    }
    return value;
  }) as World;
  return restore(world);
}

function restore(world: World): World {
  if (world.saveVersion === 1) upgradeHeights(world);
  if (world.saveVersion !== SAVE_VERSION) throw new Error(`Unsupported save version ${world.saveVersion}`);
  world.battles ??= new Map(); // saves from before tactical battles
  world.dirtyChunks = new Set();
  markAllDirty(world);
  return world;
}

// ---- browser persistence (IndexedDB; saves can be several MB) ----

const DB_NAME = 'worldstruct';
const STORE = 'saves';

const BY_DATE = 'byDate';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = e => {
      const saves = e.oldVersion === 0 ? req.result.createObjectStore(STORE) : req.transaction!.objectStore(STORE);
      // An index automatically includes old JSON saves. Its keys alone are enough to draw the menu.
      if (!saves.indexNames.contains(BY_DATE)) saves.createIndex(BY_DATE, ['meta.savedAt', 'meta.year', 'meta.name', 'meta.slot']);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

export interface SaveMeta {
  slot: string;
  name: string;
  year: number;
  savedAt: number;
}

export interface SavedView {
  camera: CameraState;
  mode: MapMode;
}

interface SlotRecord {
  meta: SaveMeta;
  data: string | World;
  view?: SavedView;
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('Save transaction aborted'));
      run(tx.objectStore(STORE), value => { result = value; });
    });
  } finally {
    db.close();
  }
}

export async function saveToSlot(slot: string, world: World, view?: SavedView): Promise<void> {
  await transact<void>('readwrite', store => {
    const meta: SaveMeta = { slot, name: world.name, year: Math.floor(world.tick / 360) + 1, savedAt: Date.now() };
    // IndexedDB clones synchronously at put(), preserving arrays, Maps, Sets and Infinity.
    // Avoid allocating an additional RLE / base64 / JSON copy of an entire planet on the UI thread.
    const rec: SlotRecord = { meta, data: { ...world, dirtyChunks: new Set<number>() }, view };
    store.put(rec, slot);
  });
}

export async function readSlot(slot: string): Promise<{ world: World; view?: SavedView } | null> {
  const rec = await transact<SlotRecord | undefined>('readonly', (store, done) => {
    const req = store.get(slot);
    req.onsuccess = () => done(req.result);
  });
  if (!rec) return null;
  const world = typeof rec.data === 'string' ? deserializeWorld(rec.data) : restore(rec.data);
  return { world, view: rec.view };
}

export async function loadFromSlot(slot: string): Promise<World | null> {
  return (await readSlot(slot))?.world ?? null;
}

export async function listSaves(): Promise<SaveMeta[]> {
  return transact<SaveMeta[]>('readonly', (store, done) => {
    const saves: SaveMeta[] = [];
    const req = store.index(BY_DATE).openKeyCursor(null, 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return done(saves);
      const [savedAt, year, name, slot] = cursor.key as [number, number, string, string];
      saves.push({ savedAt, year, name, slot });
      cursor.continue();
    };
  });
}

export async function deleteSave(slot: string): Promise<void> {
  await transact<void>('readwrite', store => { store.delete(slot); });
}

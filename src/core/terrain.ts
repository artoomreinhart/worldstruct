// Ready-made terrain (as opposed to generated): the baked Earth map and real places built from open
// geodata. A TerrainData is handed to worldgen through `WorldgenOpts.terrain`; worldgen derives biomes,
// flora, fertility and resources from it exactly as it does for its own terrain.

import type { GeoRef, World } from './types';

export interface TerrainData {
  width: number;
  /** Map height in tiles. */
  rows: number;
  /** Height levels 0..MAX_HEIGHT (below SEA_LEVEL = sea floor). */
  elevation: Uint8Array;
  temperature: Uint8Array;
  moisture: Uint8Array;
  /** River strength 0..3. */
  river: Uint8Array;
  /** 1 where a land-level tile is lake water. */
  lake: Uint8Array;
  /** Vegetation 0..3 where it is known (real places); otherwise worldgen grows its own. */
  flora?: Uint8Array;
  /** Buildings and roads that already stand (real places). Society places them as ownerless scenery. */
  structure?: Uint8Array;
  structureVariant?: Uint8Array;
  road?: Uint8Array;
  /** Biome of every tile, when the source knows the ground cover outright (otherwise it is derived from climate). */
  biome?: Uint8Array;
  /** Everything that stands on the ground as 1 m blocks (a world built by Arnis); kept in `world.ext.voxels`. */
  voxels?: VoxelData;
  /** Where on the real Earth this map lies. */
  geo?: GeoRef;
  /** Street names and house numbers of a real place; kept in `world.ext.place`. */
  labels?: PlaceLabels;
  name?: string;
  attribution?: string;
}

/** What the buildings and streets of a real place are called. */
export interface PlaceLabels {
  /** Street names; `streetOf` holds index + 1 for tiles a named street runs through (0 = none). */
  streets: string[];
  streetOf: Uint16Array;
  /** House number by tile index. */
  houseNo: Record<number, string>;
  /** Name of a notable building (church, school, town hall...) by tile index. */
  names: Record<number, string>;
  /** The real outlines of the buildings and roads; the renderer draws these instead of tile models. */
  shapes?: PlaceShapes;
}

/** Shape coordinates are stored as tile units times this (tile t spans t .. t+1). */
export const SHAPE_SCALE = 48;
/** `partAnchor` of a building part that no tile stands for. */
export const NO_ANCHOR = 0xffffffff;

/**
 * Real building footprints and road centre-lines of a place, as surveyed (not snapped to tiles).
 * A building is drawn as one or more "parts": an outline with optional courtyards, extruded from
 * `partBase` to `partTop` above the ground. Landmarks mapped in 3D come as many stacked parts.
 */
export interface PlaceShapes {
  /** Building vertices: x0, y0, x1, y1, ... */
  coords: Uint16Array;
  /** First vertex of every ring, plus one closing entry. */
  ringStart: Uint32Array;
  /** First ring of every part (its outline; the rings up to the next part are courtyards), plus one closing entry. */
  partRing: Uint32Array;
  /** Height of each part's top and underside above the ground, in decimetres. */
  partTop: Uint16Array;
  partBase: Uint16Array;
  /** Mapped wall colour 0xRRGGBB, or 0 when unknown. */
  partColor: Uint32Array;
  /** 0 homes and everything unlabelled, 1 commerce, 2 industry, 3 a monument (tower, statue): no windows. */
  partKind: Uint8Array;
  /** The tile whose structure stands for the part: when that structure falls so does the part. NO_ANCHOR = none. */
  partAnchor: Uint32Array;
  /** 1 on tiles whose structure is shown by a real building instead of a tile model. */
  covered: Uint8Array;
  /** Road vertices, and the first vertex of every line plus one closing entry. */
  roadCoords: Uint16Array;
  roadStart: Uint32Array;
  /** Road width in decimetres and surface: 0 asphalt, 1 unpaved track, 2 footpath, 3 paved walk, 4 railway. */
  roadWidth: Uint16Array;
  roadKind: Uint8Array;
}

/**
 * A block world laid over the tile grid: one tile is one column of 1 m blocks. The ground itself is the
 * tile (its height level, coloured by `surface`); `runs` holds what stands above it.
 */
export interface VoxelData {
  /** Block names ("stone_bricks", "oak_stairs[facing=east,half=bottom]"); runs and surface index into it. */
  palette: string[];
  /** Ground block of every tile (palette index), which colours the tile's top. */
  surface: Uint16Array;
  /** Height of every tile's ground when the world was made, in blocks above the lowest ground. */
  ground: Uint16Array;
  /** First run of every tile in `runs` (counted in runs), plus one closing entry. */
  colStart: Uint32Array;
  /** Runs of identical blocks, three numbers each: bottom (blocks above the lowest ground), length, palette index. */
  runs: Uint16Array;
  /** What a column is: 0 nothing, 1 built (stands while the tile's structure stands), 2 growth (while the tile has flora), 3 fixture. */
  kind: Uint8Array;
  /**
   * The place as an aerial photo sees it: red, green, blue for every tile. Where present the ground, roofs
   * and treetops take these colours instead of their blocks' (walls keep theirs: a photo from above cannot see them).
   */
  photo?: Uint8Array;
}

const MAGIC = 0x504d5357; // 'WSMP' little-endian

/** Inflate a gzip stream (browsers and Node both ship DecompressionStream). */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read a `.wsmap` file (written by scripts/bake-earth.py), gzipped or not. */
export async function parseTerrainMap(file: Uint8Array): Promise<TerrainData> {
  const raw = file[0] === 0x1f && file[1] === 0x8b ? await gunzip(file) : file;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw.length < 16 || dv.getUint32(0, true) !== MAGIC) throw new Error('Not a Worldstruct map file');
  const version = dv.getUint16(4, true);
  if (version !== 1) throw new Error(`Unsupported map version ${version}`);
  const width = dv.getUint16(6, true);
  const rows = dv.getUint16(8, true);
  const layers = dv.getUint8(10);
  const metaLen = dv.getUint32(12, true);
  const n = width * rows;
  if (layers < 5 || raw.length < 16 + metaLen + n * layers) throw new Error('Map file is truncated');
  const meta = JSON.parse(new TextDecoder().decode(raw.subarray(16, 16 + metaLen))) as {
    name?: string;
    geo?: GeoRef;
    attribution?: string;
  };
  const layer = (k: number): Uint8Array => raw.slice(16 + metaLen + k * n, 16 + metaLen + (k + 1) * n);
  return {
    width,
    rows,
    elevation: layer(0),
    temperature: layer(1),
    moisture: layer(2),
    river: layer(3),
    lake: layer(4),
    geo: meta.geo,
    name: meta.name,
    attribution: meta.attribution,
  };
}

// ---- geography: tiles <-> latitude / longitude ----

const RAD = Math.PI / 180;
const miller = (lat: number): number => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat * RAD));
const millerInv = (m: number): number => (2.5 * (Math.atan(Math.exp(0.8 * m)) - Math.PI / 4)) / RAD;
/** Metres per degree of latitude; a degree of longitude is this times cos(latitude). */
export const M_PER_DEG = 111_320;

export interface LatLon {
  lat: number;
  lon: number;
}

/** Latitude / longitude of a (fractional) tile position, or null for invented worlds. */
export function tileToLatLon(world: Pick<World, 'geo' | 'width' | 'height_'>, x: number, y: number): LatLon | null {
  const g = world.geo;
  if (!g) return null;
  if (g.kind === 'miller') {
    const mN = miller(g.latN);
    const mS = miller(g.latS);
    let lon = g.lon0 - 180 + (x / world.width) * 360;
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    return { lat: millerInv(mN - (y / world.height_) * (mN - mS)), lon };
  }
  const east = (x - world.width / 2) * g.metersPerTile;
  const south = (y - world.height_ / 2) * g.metersPerTile;
  return { lat: g.lat - south / M_PER_DEG, lon: g.lon + east / (M_PER_DEG * Math.cos(g.lat * RAD)) };
}

/** Fractional tile position of a place; may lie outside the map (check bounds). Null for invented worlds. */
export function latLonToTile(world: Pick<World, 'geo' | 'width' | 'height_'>, lat: number, lon: number): { x: number; y: number } | null {
  const g = world.geo;
  if (!g) return null;
  if (g.kind === 'miller') {
    const mN = miller(g.latN);
    const mS = miller(g.latS);
    const u = ((((lon - g.lon0 + 180) % 360) + 360) % 360) / 360;
    const clamped = Math.max(-89.5, Math.min(89.5, lat));
    return { x: u * world.width, y: ((mN - miller(clamped)) / (mN - mS)) * world.height_ };
  }
  const east = (lon - g.lon) * M_PER_DEG * Math.cos(g.lat * RAD);
  const south = (g.lat - lat) * M_PER_DEG;
  return { x: world.width / 2 + east / g.metersPerTile, y: world.height_ / 2 + south / g.metersPerTile };
}

/** "48.86° N, 2.35° E" */
export function formatLatLon(p: LatLon, digits = 2): string {
  const f = (v: number, pos: string, neg: string): string => `${Math.abs(v).toFixed(digits)}° ${v >= 0 ? pos : neg}`;
  return `${f(p.lat, 'N', 'S')}, ${f(p.lon, 'E', 'W')}`;
}

/** Ground distance one tile covers at a tile, in metres (it varies with latitude on the world map). */
export function metersPerTileAt(world: Pick<World, 'geo' | 'width' | 'height_'>, y: number): number | null {
  const g = world.geo;
  if (!g) return null;
  if (g.kind === 'local') return g.metersPerTile;
  const p = tileToLatLon(world, 0, y)!;
  return (360 / world.width) * M_PER_DEG * Math.cos(p.lat * RAD);
}

/**
 * What stands at a tile of a real place: "St Mary's Church", "12 High Street", "High Street" — or null
 * when nothing nearby has a name (and always on invented worlds).
 */
export function tileAddress(world: Pick<World, 'ext' | 'width' | 'height_'>, x: number, y: number): string | null {
  const labels = world.ext.place as PlaceLabels | undefined;
  if (!labels || x < 0 || y < 0 || x >= world.width || y >= world.height_) return null;
  const W = world.width;
  const i = y * W + x;
  // the nearest named street within a few tiles
  let street = '';
  let best = 1e9;
  const R = 5;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= world.height_) continue;
      const id = labels.streetOf[ny * W + nx];
      const d = dx * dx + dy * dy;
      if (id && d < best) {
        best = d;
        street = labels.streets[id - 1] ?? '';
      }
    }
  }
  const no = labels.houseNo[i];
  const address = street ? (no ? `${no} ${street}` : street) : no ? `No. ${no}` : '';
  const name = labels.names[i];
  return name ? (address ? `${name}, ${address}` : name) : address || null;
}

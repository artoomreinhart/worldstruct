// Build a real place as game terrain: open elevation tiles for the ground, OpenStreetMap vector tiles
// for water, woods, fields, streets and buildings. The result is an ordinary TerrainData (plus street
// names and house numbers), so the place becomes a normal, saveable world.
//
// Data:  elevation  Mapzen "terrarium" tiles on AWS Open Data (SRTM, national lidar and others)
//        map        OpenFreeMap vector tiles in the OpenMapTiles schema, (c) OpenStreetMap contributors
// This file is not a simulation module: it runs once, before the world exists, and may use the network.

import { HEIGHT_STEP, MAX_HEIGHT, SEA_LEVEL, Structure } from '../core/constants';
import { NO_ANCHOR, SHAPE_SCALE, type PlaceLabels, type PlaceShapes, type TerrainData } from '../core/terrain';
import { decodeMvt, type MvtFeature, type MvtLayer } from './mvt';
import { decodePng } from './png';

const VECTOR_INFO = 'https://tiles.openfreemap.org/planet';
const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const VECTOR_ZOOM = 14;
const EARTH_CIRC = 40_075_016.686;
export const PLACE_ATTRIBUTION =
  'Map data © OpenStreetMap contributors, tiles by OpenFreeMap (OpenMapTiles schema). Elevation: Mapzen terrain tiles on AWS Open Data.';

export interface PlaceRequest {
  lat: number;
  lon: number;
  /** Ground metres per tile. Around 8 one tile holds one house. */
  metersPerTile: number;
  /** Map edge in tiles. */
  size: number;
  /** Regional climate on the game's 0..255 scales (sampled from the Earth map); guessed from latitude if absent. */
  climate?: { temperature: number; moisture: number };
  label?: string;
  onProgress?: (text: string) => void;
  /** Replaces the network (tests). */
  fetchBytes?: (url: string) => Promise<Uint8Array>;
}

export interface PlaceResult {
  terrain: TerrainData;
  stats: { buildings: number; roadTiles: number; waterTiles: number; streets: number; addresses: number; tiles: number };
}

// ---------------------------------------------------------------- network

async function httpBytes(url: string): Promise<Uint8Array> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return new Uint8Array(0); // no tile here (open ocean): not an error
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw new Error(`Could not download map data (${(last as Error)?.message ?? last}). Check the internet connection.`);
}

async function pool<T, R>(items: T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const k = next++;
        out[k] = await work(items[k], k);
      }
    }),
  );
  return out;
}

let vectorTemplate: Promise<string> | null = null;
function vectorUrl(get: (url: string) => Promise<Uint8Array>): Promise<string> {
  vectorTemplate ??= get(VECTOR_INFO)
    .then((bytes) => {
      const info = JSON.parse(new TextDecoder().decode(bytes)) as { tiles?: string[] };
      if (!info.tiles?.[0]) throw new Error('The map tile service gave no tile address.');
      return info.tiles[0];
    })
    .catch((err) => {
      vectorTemplate = null;
      throw err;
    });
  return vectorTemplate;
}

// ---------------------------------------------------------------- rasterising

/** Even-odd fill of rings (flat x,y arrays in grid units): calls `hit` for every tile whose centre is inside. */
function fillRings(rings: number[][], N: number, hit: (i: number) => void): number {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (let k = 1; k < r.length; k += 2) {
      if (r[k] < minY) minY = r[k];
      if (r[k] > maxY) maxY = r[k];
    }
  }
  const y0 = Math.max(0, Math.ceil(minY - 0.5));
  const y1 = Math.min(N - 1, Math.floor(maxY - 0.5));
  let count = 0;
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const sy = y + 0.5;
    xs.length = 0;
    for (const r of rings) {
      const m = r.length;
      for (let k = 0; k < m; k += 2) {
        const ay = r[k + 1];
        const by = r[(k + 3) % m];
        if (ay <= sy !== by <= sy) xs.push(r[k] + ((sy - ay) / (by - ay)) * (r[(k + 2) % m] - r[k]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(N - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let x = xa; x <= xb; x++) {
        hit(y * N + x);
        count++;
      }
    }
  }
  return count;
}

/** Walk a polyline tile by tile, keeping it 4-connected, `width` tiles wide. */
function drawLine(pts: number[], N: number, width: number, hit: (i: number) => void): void {
  const lo = -Math.floor((width - 1) / 2);
  const hi = Math.ceil((width - 1) / 2);
  const stamp = (cx: number, cy: number): void => {
    for (let oy = lo; oy <= hi; oy++) {
      for (let ox = lo; ox <= hi; ox++) {
        const x = cx + ox;
        const y = cy + oy;
        if (x >= 0 && y >= 0 && x < N && y < N) hit(y * N + x);
      }
    }
  };
  let px = NaN;
  let py = NaN;
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const x0 = pts[k];
    const y0 = pts[k + 1];
    const x1 = pts[k + 2];
    const y1 = pts[k + 3];
    if (Math.max(x0, x1) < -2 || Math.max(y0, y1) < -2 || Math.min(x0, x1) > N + 2 || Math.min(y0, y1) > N + 2) {
      px = NaN;
      continue;
    }
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 3));
    for (let s = 0; s <= steps; s++) {
      const cx = Math.floor(x0 + ((x1 - x0) * s) / steps);
      const cy = Math.floor(y0 + ((y1 - y0) * s) / steps);
      if (cx === px && cy === py) continue;
      if (!Number.isNaN(px) && cx !== px && cy !== py) stamp(cx, py);
      stamp(cx, cy);
      px = cx;
      py = cy;
    }
  }
}

const ringArea = (r: number[]): number => {
  let a = 0;
  for (let k = 0, m = r.length; k < m; k += 2) a += r[k] * r[(k + 3) % m] - r[(k + 2) % m] * r[k + 1];
  return a / 2;
};

/** Split a polygon feature into its polygons (an outer ring followed by its holes). */
function polygonsOf(parts: number[][]): number[][][] {
  const out: number[][][] = [];
  let outerSign = 0;
  for (const ring of parts) {
    if (ring.length < 6) continue;
    const a = ringArea(ring);
    if (a === 0) continue;
    if (!outerSign) outerSign = Math.sign(a);
    if (Math.sign(a) === outerSign || !out.length) out.push([ring]);
    else out[out.length - 1].push(ring);
  }
  return out;
}

/** Chamfer distance (in tiles) to the nearest tile where src is set. */
function distanceTo(src: Uint8Array, N: number): Float32Array {
  const d = new Float32Array(N * N);
  for (let i = 0; i < d.length; i++) d[i] = src[i] ? 0 : 1e6;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) v = Math.min(v, d[i - N] + 1);
      d[i] = v;
    }
  }
  for (let y = N - 1; y >= 0; y--) {
    for (let x = N - 1; x >= 0; x--) {
      const i = y * N + x;
      let v = d[i];
      if (x < N - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < N - 1) v = Math.min(v, d[i + N] + 1);
      d[i] = v;
    }
  }
  return d;
}

/** Cheap repeatable 0..1 noise per tile. */
function hash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- what OpenStreetMap things become

const ROAD_CLASS: Record<string, { level: number; meters: number }> = {
  motorway: { level: 2, meters: 22 },
  trunk: { level: 2, meters: 16 },
  primary: { level: 2, meters: 13 },
  secondary: { level: 2, meters: 10 },
  tertiary: { level: 2, meters: 8 },
  minor: { level: 2, meters: 6 },
  busway: { level: 2, meters: 6 },
  service: { level: 1, meters: 4 },
  track: { level: 1, meters: 3 },
};

const S = Structure;
/** POI class / subclass -> the structure that stands for it, and how much it outranks plain shops. */
const POI: Record<string, { st: number; level: number; weight: number }> = {
  place_of_worship: { st: S.Temple, level: 1, weight: 5 },
  cathedral: { st: S.Temple, level: 3, weight: 6 },
  town_hall: { st: S.Palace, level: 2, weight: 6 },
  townhall: { st: S.Palace, level: 2, weight: 6 },
  courthouse: { st: S.Palace, level: 1, weight: 4 },
  embassy: { st: S.Palace, level: 1, weight: 3 },
  palace: { st: S.Palace, level: 3, weight: 6 },
  castle: { st: S.Fort, level: 2, weight: 6 },
  fort: { st: S.Fort, level: 2, weight: 6 },
  police: { st: S.Barracks, level: 1, weight: 4 },
  fire_station: { st: S.Barracks, level: 1, weight: 4 },
  military: { st: S.Barracks, level: 2, weight: 4 },
  library: { st: S.Library, level: 1, weight: 5 },
  school: { st: S.Library, level: 1, weight: 4 },
  college: { st: S.Library, level: 2, weight: 5 },
  university: { st: S.Library, level: 3, weight: 5 },
  museum: { st: S.Library, level: 2, weight: 5 },
  monument: { st: S.Monument, level: 1, weight: 5 },
  memorial: { st: S.Monument, level: 0, weight: 3 },
  attraction: { st: S.Monument, level: 1, weight: 3 },
  tower: { st: S.Tower, level: 2, weight: 4 },
  lighthouse: { st: S.Tower, level: 2, weight: 5 },
  water_tower: { st: S.Tower, level: 1, weight: 3 },
  cemetery: { st: S.Tomb, level: 1, weight: 2 },
  grave_yard: { st: S.Tomb, level: 1, weight: 2 },
  shop: { st: S.Market, level: 1, weight: 1 },
  grocery: { st: S.Market, level: 1, weight: 2 },
  supermarket: { st: S.Market, level: 2, weight: 2 },
  mall: { st: S.Market, level: 3, weight: 3 },
  marketplace: { st: S.Market, level: 2, weight: 3 },
  clothing_store: { st: S.Market, level: 1, weight: 1 },
  restaurant: { st: S.Market, level: 0, weight: 1 },
  cafe: { st: S.Market, level: 0, weight: 1 },
  bar: { st: S.Market, level: 0, weight: 1 },
  beer: { st: S.Market, level: 0, weight: 1 },
  fast_food: { st: S.Market, level: 0, weight: 1 },
  bank: { st: S.Market, level: 2, weight: 2 },
  harbor: { st: S.Dock, level: 1, weight: 3 },
};

const WANT = new Set(['water', 'waterway', 'landcover', 'landuse', 'park', 'building', 'transportation', 'transportation_name', 'poi', 'housenumber']);

// ---------------------------------------------------------------- the builder

export async function buildPlace(req: PlaceRequest): Promise<PlaceResult> {
  const N = Math.max(64, Math.min(1024, Math.round(req.size / 16) * 16));
  const mpt = Math.max(2, Math.min(64, req.metersPerTile));
  const lat0 = Math.max(-84, Math.min(84, req.lat));
  const lon0 = ((((req.lon + 180) % 360) + 360) % 360) - 180;
  const get = req.fetchBytes ?? httpBytes;
  const say = req.onProgress ?? (() => {});
  const n = N * N;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);

  // Web-Mercator "world tile" coordinates at a zoom, and their scale to grid tiles around the centre.
  const mercX = (z: number): number => ((lon0 + 180) / 360) * 2 ** z;
  const mercY = (z: number): number => ((1 - Math.asinh(Math.tan((lat0 * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
  const scale = (z: number): number => (EARTH_CIRC * cosLat) / 2 ** z / mpt; // grid tiles per world tile

  // ---- what to download
  const vk = scale(VECTOR_ZOOM);
  const vcx = mercX(VECTOR_ZOOM);
  const vcy = mercY(VECTOR_ZOOM);
  const half = N / 2;
  const vTiles: Array<[number, number]> = [];
  for (let ty = Math.floor(vcy - half / vk); ty <= Math.floor(vcy + half / vk); ty++) {
    for (let tx = Math.floor(vcx - half / vk); tx <= Math.floor(vcx + half / vk); tx++) vTiles.push([tx, ty]);
  }
  const target = Math.max(mpt, 10) * 1.2; // elevation data is no finer than ~10 m anywhere
  const dz = Math.max(0, Math.min(14, Math.ceil(Math.log2((EARTH_CIRC * cosLat) / (256 * target)))));
  const dk = scale(dz);
  const dcx = mercX(dz);
  const dcy = mercY(dz);
  const dx0 = Math.floor(dcx - half / dk - 0.01);
  const dy0 = Math.floor(dcy - half / dk - 0.01);
  const dx1 = Math.floor(dcx + half / dk + 0.01);
  const dy1 = Math.floor(dcy + half / dk + 0.01);
  const dTiles: Array<[number, number]> = [];
  for (let ty = dy0; ty <= dy1; ty++) for (let tx = dx0; tx <= dx1; tx++) dTiles.push([tx, ty]);
  if (vTiles.length > 180) throw new Error('That area is too large to download. Pick a smaller map or a finer scale.');

  const wrap = (x: number, z: number): number => ((x % 2 ** z) + 2 ** z) % 2 ** z;
  const total = vTiles.length + dTiles.length;
  let done = 0;
  const tick = (): void => say(`Downloading map data… ${++done} / ${total}`);
  say(`Downloading map data… 0 / ${total}`);
  const template = await vectorUrl(get);

  // ---- elevation mosaic (metres), sampled at every grid tile centre
  const mw = (dx1 - dx0 + 1) * 256;
  const mh = (dy1 - dy0 + 1) * 256;
  const mosaic = new Float32Array(mw * mh);
  const demJob = pool(dTiles, 6, async ([tx, ty]) => {
    try {
      const bytes = await get(TERRAIN_URL.replace('{z}', String(dz)).replace('{x}', String(wrap(tx, dz))).replace('{y}', String(ty)));
      if (bytes.length) {
        const png = await decodePng(bytes);
        if (png.width === 256 && png.height === 256 && png.channels >= 3) {
          const ox = (tx - dx0) * 256;
          const oy = (ty - dy0) * 256;
          for (let y = 0; y < 256; y++) {
            for (let x = 0; x < 256; x++) {
              const p = (y * 256 + x) * png.channels;
              mosaic[(oy + y) * mw + ox + x] = png.data[p] * 256 + png.data[p + 1] + png.data[p + 2] / 256 - 32768;
            }
          }
        }
      }
    } finally {
      tick();
    }
  });

  // ---- vector tiles
  const vecJob = pool(vTiles, 8, async ([tx, ty]) => {
    try {
      const max = 2 ** VECTOR_ZOOM;
      if (ty < 0 || ty >= max) return null;
      const bytes = await get(template.replace('{z}', String(VECTOR_ZOOM)).replace('{x}', String(wrap(tx, VECTOR_ZOOM))).replace('{y}', String(ty)));
      return bytes.length ? decodeMvt(bytes, WANT) : null;
    } finally {
      tick();
    }
  });
  const [, vec] = await Promise.all([demJob, vecJob]);
  say('Raising the land…');

  // ---- grids
  const water = new Uint8Array(n); // 1 sea, 2 inland
  const cover = new Uint8Array(n); // 1 wood, 2 grass, 3 farmland, 4 sand, 5 rock, 6 wetland, 7 ice
  const use = new Uint8Array(n); // 1 residential, 2 commercial, 3 industrial, 4 cemetery, 5 military, 6 park
  const road = new Uint8Array(n);
  const bridge = new Uint8Array(n);
  const stream = new Uint8Array(n);
  const built = new Uint8Array(n); // house level + 1
  const special = new Uint8Array(n);
  const specialLevel = new Uint8Array(n);
  const specialWeight = new Uint8Array(n);
  const streetOf = new Uint16Array(n);
  const streets: string[] = [];
  const streetIds = new Map<string, number>();
  const houseNo: Record<number, string> = {};
  const names: Record<number, string> = {};
  let buildings = 0;

  /** Feature geometry in grid units. */
  const toGrid = (f: MvtFeature, layer: MvtLayer, tx: number, ty: number): number[][] =>
    f.parts.map((part) => {
      const out = new Array<number>(part.length);
      for (let k = 0; k < part.length; k += 2) {
        out[k] = half + (tx + part[k] / layer.extent - vcx) * vk;
        out[k + 1] = half + (ty + part[k + 1] / layer.extent - vcy) * vk;
      }
      return out;
    });
  const each = (name: string, fn: (f: MvtFeature, geo: number[][], tx: number, ty: number) => void): void => {
    vec.forEach((layers, k) => {
      const layer = layers?.get(name);
      if (!layer) return;
      const [tx, ty] = vTiles[k];
      for (const f of layer.features) fn(f, toGrid(f, layer, tx, ty), tx, ty);
    });
  };
  /** Does a grid point lie in vector tile (tx, ty) proper, not in the margin it shares with its neighbours? */
  const ownedBy = (gx: number, gy: number, tx: number, ty: number): boolean => {
    const u = (gx - half) / vk + vcx - tx;
    const v = (gy - half) / vk + vcy - ty;
    return u >= 0 && u < 1 && v >= 0 && v < 1;
  };

  // ---- real shapes, kept as surveyed for the renderer
  const q = (v: number): number => Math.max(0, Math.min(65535, Math.round(v * SHAPE_SCALE)));
  const bCoords: number[] = [];
  const bRingStart: number[] = [0];
  const bPartRing: number[] = [0];
  const bTop: number[] = [];
  const bBase: number[] = [];
  const bColor: number[] = [];
  const bKind: number[] = [];
  const bAnchor: number[] = [];
  const bCentre: number[] = []; // tile under the middle of each part
  const raisedTile = new Uint8Array(n); // tiles under building parts that start above the ground: 3D-mapped structures
  const covered = new Uint8Array(n);
  const rCoords: number[] = [];
  const rStart: number[] = [0];
  const rWidth: number[] = [];
  const rKind: number[] = [];
  /** Keep the parts of a line that lie on the map. */
  const keepLine = (line: number[], meters: number, kind: number): void => {
    let open = false;
    const close = (): void => {
      if (!open) return;
      open = false;
      if (rCoords.length / 2 - rStart[rStart.length - 1] >= 2) {
        rStart.push(rCoords.length / 2);
        rWidth.push(Math.round(meters * 10));
        rKind.push(kind);
      } else rCoords.length = rStart[rStart.length - 1] * 2;
    };
    for (let k = 0; k + 3 < line.length; k += 2) {
      // Liang-Barsky clip of the segment to the map square
      let t0 = 0;
      let t1 = 1;
      const dx = line[k + 2] - line[k];
      const dy = line[k + 3] - line[k + 1];
      let inside = true;
      for (const [pp, qq] of [[-dx, line[k]], [dx, N - line[k]], [-dy, line[k + 1]], [dy, N - line[k + 1]]]) {
        if (pp === 0) {
          if (qq < 0) inside = false;
        } else {
          const r = qq / pp;
          if (pp < 0) t0 = Math.max(t0, r);
          else t1 = Math.min(t1, r);
        }
      }
      if (!inside || t0 >= t1) {
        close();
        continue;
      }
      if (!open || t0 > 0) {
        close();
        open = true;
        rCoords.push(q(line[k] + dx * t0), q(line[k + 1] + dy * t0));
      }
      rCoords.push(q(line[k] + dx * t1), q(line[k + 1] + dy * t1));
      if (t1 < 1) close();
    }
    close();
  };

  const keepLine2 = (geo: number[][], meters: number, kind: number): void => {
    for (const line of geo) keepLine(line, meters, kind);
  };

  each('landcover', (f, geo) => {
    if (f.type !== 3) return;
    const c = String(f.props.class ?? '');
    const code = c === 'wood' ? 1 : c === 'grass' ? 2 : c === 'farmland' ? 3 : c === 'sand' ? 4 : c === 'rock' ? 5 : c === 'wetland' ? 6 : c === 'ice' ? 7 : 0;
    if (!code) return;
    // scrub and heath read better as rough grass than as lawns
    fillRings(geo, N, (i) => {
      if (code !== 2 || cover[i] === 0) cover[i] = code;
    });
  });
  each('landuse', (f, geo) => {
    if (f.type !== 3) return;
    const c = String(f.props.class ?? '');
    const code =
      c === 'residential' || c === 'suburb' || c === 'neighbourhood' ? 1
      : c === 'commercial' || c === 'retail' ? 2
      : c === 'industrial' || c === 'railway' || c === 'quarry' ? 3
      : c === 'cemetery' ? 4
      : c === 'military' ? 5
      : c === 'park' || c === 'pitch' || c === 'playground' || c === 'stadium' || c === 'garages' ? 6
      : 0;
    if (code) fillRings(geo, N, (i) => (use[i] = code));
  });
  each('park', (f, geo) => {
    if (f.type === 3) fillRings(geo, N, (i) => { if (!use[i]) use[i] = 6; });
  });
  each('water', (f, geo) => {
    if (f.type !== 3 || f.props.brunnel === 'tunnel') return;
    const c = String(f.props.class ?? '');
    if (c === 'swimming_pool') return;
    const kind = c === 'ocean' ? 1 : 2;
    for (const poly of polygonsOf(geo)) fillRings(poly, N, (i) => { if (water[i] !== 1) water[i] = kind; });
  });
  each('waterway', (f, geo) => {
    if (f.type !== 2 || f.props.brunnel === 'tunnel') return;
    const c = String(f.props.class ?? '');
    const size = c === 'river' ? 2 : c === 'canal' ? 1 : c === 'stream' && mpt <= 12 ? 1 : 0;
    if (size) for (const line of geo) drawLine(line, N, 1, (i) => { if (stream[i] < size) stream[i] = size; });
  });
  each('transportation', (f, geo) => {
    if (f.type !== 2 || f.props.brunnel === 'tunnel') return;
    const c = String(f.props.class ?? '');
    const sub = String(f.props.subclass ?? '');
    const minor = f.props.service === 'parking_aisle' || f.props.service === 'driveway';
    // the surveyed line, at its real width
    if (c === 'rail' || c === 'transit') keepLine2(geo, c === 'rail' && !f.props.service ? 3.2 : 2.4, 4);
    else if (c === 'path') keepLine2(geo, sub === 'pedestrian' ? 5 : sub === 'steps' ? 2.5 : 2, sub === 'pedestrian' || sub === 'footway' || sub === 'steps' ? 3 : 2);
    else if (c === 'track') keepLine2(geo, 3, 1);
    else if (ROAD_CLASS[c]) keepLine2(geo, minor ? 3.2 : ROAD_CLASS[c].meters, 0);
    // and the tiles it makes passable for the simulation
    let spec = ROAD_CLASS[c];
    if (!spec && c === 'path' && (sub === 'pedestrian' || mpt <= 5)) spec = { level: 1, meters: 2 };
    if (!spec || (c === 'service' && (mpt > 10 || minor))) return;
    const width = Math.max(1, Math.min(4, Math.round(spec.meters / mpt)));
    const isBridge = f.props.brunnel === 'bridge' && spec.level === 2;
    for (const line of geo) {
      drawLine(line, N, width, (i) => {
        if (road[i] < spec.level) road[i] = spec.level;
        if (isBridge) bridge[i] = 1;
      });
    }
  });
  each('transportation_name', (f, geo) => {
    const name = String(f.props.name ?? '').trim();
    if (f.type !== 2 || !name || streets.length >= 65000) return;
    let id = streetIds.get(name);
    if (id === undefined) {
      id = streets.push(name);
      streetIds.set(name, id);
    }
    for (const line of geo) drawLine(line, N, 1, (i) => (streetOf[i] = id!));
  });

  // bridges carry their road across the water as a causeway
  for (let i = 0; i < n; i++) if (bridge[i] && water[i]) water[i] = 0;

  // ---- buildings. Two things happen to every footprint: its real outline is kept for the renderer, and
  // the tiles whose centres it covers become structure tiles so the simulation knows the ground is built on.
  const minArea = Math.max(0.3, 22 / (mpt * mpt)); // in tiles: sheds and garages claim no tile of their own
  const touched = new Uint8Array(n); // tiles a wall runs through: no trees there
  const parseColour = (v: unknown): number => {
    const m = typeof v === 'string' ? /^#([0-9a-f]{6})$/i.exec(v.trim()) : null;
    return m ? parseInt(m[1], 16) || 0x010101 : 0;
  };
  each('building', (f, geo, tx, ty) => {
    if (f.type !== 3) return;
    const outline = f.props.hide_3d === true; // a building mapped in 3D: its parts follow as separate shapes
    const rawTop = Number(f.props.render_height) || 0;
    const base = Math.max(0, Number(f.props.render_min_height) || 0);
    const top = Math.max(base + 2.4, rawTop > 0 ? rawTop : 5);
    const level = top < 4.5 ? 0 : top < 9.5 ? 1 : top < 18 ? 2 : 3;
    const colour = parseColour(f.props.colour);
    for (const poly of polygonsOf(geo)) {
      const outer = poly[0];
      const area = Math.abs(ringArea(outer));
      if (area * mpt * mpt < 3) continue;
      let cx = 0;
      let cy = 0;
      for (let k = 0; k < outer.length; k += 2) {
        cx += outer[k];
        cy += outer[k + 1];
      }
      cx /= outer.length / 2;
      cy /= outer.length / 2;
      // tiles: the ones whose centre is inside; the nearest hit to the middle speaks for the whole shape
      let anchor = -1;
      let anchorD = Infinity;
      let fresh = 0;
      fillRings(poly, N, (i) => {
        if (base > 0) raisedTile[i] = 1;
        if (water[i]) return;
        covered[i] = 1;
        if (road[i]) return;
        if (!built[i]) fresh++;
        built[i] = Math.max(built[i], level + 1);
        const d = ((i % N) + 0.5 - cx) ** 2 + (((i / N) | 0) + 0.5 - cy) ** 2;
        if (d < anchorD) {
          anchorD = d;
          anchor = i;
        }
      });
      if (anchor < 0 && base === 0 && area >= minArea) {
        // too small or thin to cover a tile centre: it still takes the free tile nearest its middle
        let bestD = 2.6;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const x = Math.floor(cx) + ox;
            const y = Math.floor(cy) + oy;
            if (x < 0 || y < 0 || x >= N || y >= N) continue;
            const i = y * N + x;
            if (water[i] || road[i] || built[i]) continue;
            const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
            if (d < bestD) {
              bestD = d;
              anchor = i;
            }
          }
        }
        if (anchor >= 0) {
          built[anchor] = level + 1;
          covered[anchor] = 1;
          fresh = 1;
        }
      }
      if (fresh && !outline) buildings++;
      for (const ring of poly) drawLine([...ring, ring[0], ring[1]], N, 1, (i) => (touched[i] = 1));
      // the shape itself, once (neighbouring map tiles repeat what lies on their shared edge)
      if (outline || cx < 0 || cy < 0 || cx >= N || cy >= N || !ownedBy(cx, cy, tx, ty)) continue;
      let rings = 0;
      for (const ring of poly) {
        const start = bCoords.length;
        for (let k = 0; k < ring.length; k += 2) {
          const x = q(ring[k]);
          const y = q(ring[k + 1]);
          const m = bCoords.length;
          if (m > start && bCoords[m - 2] === x && bCoords[m - 1] === y) continue;
          bCoords.push(x, y);
        }
        if (bCoords.length - start >= 4 && bCoords[start] === bCoords[bCoords.length - 2] && bCoords[start + 1] === bCoords[bCoords.length - 1]) bCoords.length -= 2;
        if (bCoords.length - start < 6) {
          bCoords.length = start;
          if (ring === outer) break; // a degenerate outline: nothing to draw
          continue;
        }
        bRingStart.push(bCoords.length / 2);
        rings++;
      }
      if (!rings) continue;
      bPartRing.push(bRingStart.length - 1);
      bTop.push(Math.min(65535, Math.round(top * 10)));
      bBase.push(Math.min(65535, Math.round(base * 10)));
      bColor.push(colour);
      const u = use[Math.floor(cy) * N + Math.floor(cx)];
      bKind.push(u === 2 ? 1 : u === 3 ? 2 : 0);
      bAnchor.push(anchor >= 0 ? anchor : NO_ANCHOR);
      bCentre.push(Math.floor(cy) * N + Math.floor(cx));
    }
  });

  // ---- points of interest pick out temples, halls, schools, shops...
  const nearBuilt = (gx: number, gy: number): number => {
    const x = Math.floor(gx);
    const y = Math.floor(gy);
    if (x < 0 || y < 0 || x >= N || y >= N) return -1;
    if (built[y * N + x]) return y * N + x;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx >= 0 && ny >= 0 && nx < N && ny < N && built[ny * N + nx]) return ny * N + nx;
      }
    }
    return -1;
  };
  each('poi', (f, geo) => {
    if (f.type !== 1 || !geo[0]) return;
    const spec = POI[String(f.props.subclass ?? '')] ?? POI[String(f.props.class ?? '')];
    if (!spec) return;
    const [gx, gy] = geo[0];
    let i = nearBuilt(gx, gy);
    if (i < 0) {
      // monuments, graves and towers stand in the open
      if (spec.st !== S.Monument && spec.st !== S.Tomb && spec.st !== S.Tower) return;
      const x = Math.floor(gx);
      const y = Math.floor(gy);
      if (x < 0 || y < 0 || x >= N || y >= N) return;
      i = y * N + x;
      if (water[i] || road[i]) return;
    }
    if (spec.weight < specialWeight[i]) return;
    if (spec.weight === 1) {
      // shops and eating places: one market per little cluster, not a wall of them
      const x = i % N;
      const y = (i / N) | 0;
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx >= 0 && ny >= 0 && nx < N && ny < N && special[ny * N + nx] === S.Market && (ox || oy)) return;
        }
      }
    }
    special[i] = spec.st;
    specialLevel[i] = spec.level;
    specialWeight[i] = spec.weight;
    const name = String(f.props.name ?? '').trim();
    if (name && spec.weight >= 2) names[i] = name.slice(0, 60);
  });
  // A monument mapped in 3D (a lattice tower, a statue on its plinth) is a structure, not a block of flats:
  // every part of it is drawn without windows. It is whatever is built in one piece with the raised
  // parts beside the monument's point of interest.
  {
    const monumental = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (special[i] !== S.Monument && special[i] !== S.Tower) continue;
      const x0 = i % N;
      const y0 = (i / N) | 0;
      const seeds: number[] = [];
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const x = x0 + ox;
          const y = y0 + oy;
          if (x >= 0 && y >= 0 && x < N && y < N && raisedTile[y * N + x] && !monumental[y * N + x]) seeds.push(y * N + x);
        }
      }
      if (!seeds.length) continue;
      // first try the whole connected building; if that runs away into a city block, only its raised parts
      for (const within of [covered, raisedTile]) {
        const seen = new Set<number>(seeds);
        const stack = [...seeds];
        while (stack.length && seen.size <= 700) {
          const c = stack.pop()!;
          const x = c % N;
          for (const j of [x > 0 ? c - 1 : -1, x < N - 1 ? c + 1 : -1, c - N, c + N]) {
            if (j >= 0 && j < n && within[j] && !seen.has(j)) {
              seen.add(j);
              stack.push(j);
            }
          }
        }
        if (seen.size <= 700) {
          for (const c of seen) monumental[c] = 1;
          break;
        }
      }
    }
    // raised parts a step away belong too (the feet of a tower standing apart from its platforms)
    const beside = (c: number): boolean => {
      const x0 = c % N;
      const y0 = (c / N) | 0;
      for (let oy = -3; oy <= 3; oy++) {
        for (let ox = -3; ox <= 3; ox++) {
          const x = x0 + ox;
          const y = y0 + oy;
          if (x >= 0 && y >= 0 && x < N && y < N && monumental[y * N + x]) return true;
        }
      }
      return false;
    };
    for (let p = 0; p < bKind.length; p++) if (monumental[bCentre[p]] || (bBase[p] > 0 && beside(bCentre[p]))) bKind[p] = 3;
  }

  let addresses = 0;
  each('housenumber', (f, geo) => {
    if (f.type !== 1 || !geo[0]) return;
    const no = String(f.props.housenumber ?? '').trim();
    if (!no) return;
    const i = nearBuilt(geo[0][0], geo[0][1]);
    if (i >= 0 && !houseNo[i]) {
      houseNo[i] = no.slice(0, 12);
      addresses++;
    }
  });

  // ---- elevation: metres at tile centres, lightly smoothed (survey noise would make every street bumpy)
  say('Raising the land…');
  let elev = new Float32Array(n);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fx = Math.max(0, Math.min(mw - 1.001, (dcx + (x + 0.5 - half) / dk - dx0) * 256 - 0.5));
      const fy = Math.max(0, Math.min(mh - 1.001, (dcy + (y + 0.5 - half) / dk - dy0) * 256 - 0.5));
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const ax = fx - ix;
      const ay = fy - iy;
      const p = iy * mw + ix;
      elev[y * N + x] = (mosaic[p] * (1 - ax) + mosaic[p + 1] * ax) * (1 - ay) + (mosaic[p + mw] * (1 - ax) + mosaic[p + mw + 1] * ax) * ay;
    }
  }
  for (let pass = 0; pass < (mpt <= 6 ? 3 : 2); pass++) {
    const next = new Float32Array(n);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        next[i] = (elev[i] * 4 + elev[x > 0 ? i - 1 : i] + elev[x < N - 1 ? i + 1 : i] + elev[y > 0 ? i - N : i] + elev[y < N - 1 ? i + N : i]) / 8;
      }
    }
    elev = next;
  }

  // Inland water joined to the sea is sea (estuaries, harbours). Flood from the sea tiles.
  {
    const stack: number[] = [];
    for (let i = 0; i < n; i++) if (water[i] === 1) stack.push(i);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % N;
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
        if (j >= 0 && j < n && water[j] === 2) {
          water[j] = 1;
          stack.push(j);
        }
      }
    }
  }

  // Vertical scale: true to the horizontal one where the relief allows; steeper country is compressed so
  // towns do not turn into "mountains" (biomes are tied to absolute height levels).
  let hasSea = false;
  let lowest = Infinity;
  const landElev: number[] = [];
  for (let i = 0; i < n; i++) {
    if (water[i] === 1) hasSea = true;
    else {
      if (elev[i] < lowest) lowest = elev[i];
      if (i % 7 === 0) landElev.push(elev[i]);
    }
  }
  if (!Number.isFinite(lowest)) lowest = 0;
  const base = hasSea ? Math.min(0, lowest) : lowest;
  landElev.sort((a, b) => a - b);
  const relief = Math.max(1, (landElev[Math.floor(landElev.length * 0.995)] ?? base) - base);
  const topLevel = relief <= 300 ? 44 : Math.min(100, 44 + ((relief - 300) / 1200) * 56);
  const metersPerLevel = Math.max(mpt * HEIGHT_STEP, relief / (topLevel - (SEA_LEVEL + 1)));

  const elevation = new Uint8Array(n);
  const landMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) landMask[i] = water[i] === 1 ? 0 : 1;
  const toShore = distanceTo(landMask, N);
  for (let i = 0; i < n; i++) {
    if (water[i] === 1) elevation[i] = SEA_LEVEL - 1 - Math.min(4, Math.floor(toShore[i] / 4));
    else elevation[i] = Math.max(SEA_LEVEL + 1, Math.min(MAX_HEIGHT - 2, Math.round(SEA_LEVEL + 1 + (elev[i] - base) / metersPerLevel)));
  }
  // every lake and river reach is flat, at the level of its lowest shore
  const lake = new Uint8Array(n);
  {
    const seen = new Uint8Array(n);
    for (let s = 0; s < n; s++) {
      if (water[s] !== 2 || seen[s]) continue;
      const comp: number[] = [s];
      seen[s] = 1;
      let level = 255;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k];
        const x = i % N;
        if (elevation[i] < level) level = elevation[i];
        for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
          if (j < 0 || j >= n) continue;
          if (water[j] === 2) {
            if (!seen[j]) {
              seen[j] = 1;
              comp.push(j);
            }
          } else if (water[j] === 0 && elevation[j] < level) level = elevation[j];
        }
      }
      for (const i of comp) {
        elevation[i] = level;
        lake[i] = 1;
      }
    }
  }

  // ---- climate and ground cover
  const fallbackT = Math.max(0, Math.min(1, 1.04 - (1.1 * Math.abs(lat0)) / 90));
  const t0 = req.climate ? req.climate.temperature / 255 : fallbackT;
  const m0 = req.climate ? req.climate.moisture / 255 : 0.5;
  const hot = t0 >= 0.7;
  const cold = t0 < 0.38;
  const treeM = cold ? Math.max(m0, 0.42) : hot ? Math.max(m0, 0.62) : Math.max(m0, 0.5);
  const dryLimit = 0.12 + 0.13 * Math.min(1, Math.max(0, (t0 - 0.4) / 0.3)) + 0.09;
  // open ground: grass where the climate would grow forest, the climate's own cover where it is drier
  const openM = cold ? Math.min(m0, 0.3) : hot ? (m0 >= 0.46 ? 0.52 : m0) : m0 >= dryLimit ? 0.37 : m0;
  const temperature = new Uint8Array(n);
  const moisture = new Uint8Array(n);
  const flora = new Uint8Array(n);
  const structure = new Uint8Array(n);
  const structureVariant = new Uint8Array(n);
  const river = new Uint8Array(n);
  let roadTiles = 0;
  let waterTiles = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let t = t0;
      let m = openM;
      const c = cover[i];
      if (c === 1) m = treeM;
      else if (c === 4) m = 0.04;
      else if (c === 6) m = 0.92;
      else if (c === 7) t = 0.03;
      temperature[i] = Math.round(t * 255);
      moisture[i] = Math.round(Math.max(0, Math.min(1, m + (hash(x, y, 1) - 0.5) * 0.02)) * 255);
      if (water[i]) {
        waterTiles++;
        road[i] = 0;
        continue;
      }
      if (road[i]) roadTiles++;
      else if (stream[i]) river[i] = stream[i];
      const r = hash(x, y, 2);
      if (built[i]) {
        const st = special[i];
        if (st) {
          structure[i] = st;
          structureVariant[i] = specialLevel[i];
        } else {
          const u = use[i];
          structure[i] = u === 3 ? S.Workshop : u === 5 ? S.Barracks : u === 2 && r < 0.35 ? S.Market : S.House;
          structureVariant[i] = built[i] - 1;
        }
        continue;
      }
      if (special[i]) {
        structure[i] = special[i];
        structureVariant[i] = specialLevel[i];
        continue;
      }
      if (road[i] || touched[i]) continue;
      if (c === 1) flora[i] = r < 0.7 ? 3 : 2;
      else if (c === 3) {
        // fields in a patchwork: ploughed, grazed, fallow
        const field = hash(Math.floor(x / 6 + hash(0, Math.floor(y / 5), 3) * 3), Math.floor(y / 5), 4);
        if (field < 0.45) structure[i] = S.Farm;
        else if (field < 0.7) structure[i] = S.Pasture;
      } else if (use[i] === 4) {
        if (r < 0.3) structure[i] = S.Tomb;
        else if (r > 0.85) flora[i] = 1;
      } else if (c === 2 || use[i] === 6) flora[i] = r < 0.2 ? 2 : r < 0.42 ? 1 : 0;
      else if (use[i] === 1) flora[i] = r < 0.22 ? 1 : 0;
      else if (c === 0 && use[i] === 0) flora[i] = r < 0.08 ? 1 : 0;
    }
  }

  const shapes: PlaceShapes = {
    coords: Uint16Array.from(bCoords),
    ringStart: Uint32Array.from(bRingStart),
    partRing: Uint32Array.from(bPartRing),
    partTop: Uint16Array.from(bTop),
    partBase: Uint16Array.from(bBase),
    partColor: Uint32Array.from(bColor),
    partKind: Uint8Array.from(bKind),
    partAnchor: Uint32Array.from(bAnchor),
    covered,
    roadCoords: Uint16Array.from(rCoords),
    roadStart: Uint32Array.from(rStart),
    roadWidth: Uint16Array.from(rWidth),
    roadKind: Uint8Array.from(rKind),
  };
  const labels: PlaceLabels = { streets, streetOf, houseNo, names, shapes };
  const name = req.label?.trim() || `${Math.abs(lat0).toFixed(3)}° ${lat0 >= 0 ? 'N' : 'S'}, ${Math.abs(lon0).toFixed(3)}° ${lon0 >= 0 ? 'E' : 'W'}`;
  return {
    terrain: {
      width: N,
      rows: N,
      elevation,
      temperature,
      moisture,
      river,
      lake,
      flora,
      structure,
      structureVariant,
      road,
      geo: { kind: 'local', lat: lat0, lon: lon0, metersPerTile: mpt, label: name },
      labels,
      name,
      attribution: PLACE_ATTRIBUTION,
    },
    stats: { buildings, roadTiles, waterTiles, streets: streets.length, addresses, tiles: total },
  };
}

// ---------------------------------------------------------------- place search

export interface PlaceHit {
  name: string;
  lat: number;
  lon: number;
}

/** Look a place name or address up with OpenStreetMap's Nominatim service. */
export async function searchPlaces(query: string): Promise<PlaceHit[]> {
  const q = query.trim();
  if (!q) return [];
  // "51.5, -0.12" style input needs no lookup
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q);
  if (m && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180) {
    return [{ name: `${m[1]}, ${m[2]}`, lat: Number(m[1]), lon: Number(m[2]) }];
  }
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(String(res.status));
    const rows = (await res.json()) as Array<{ display_name: string; lat: string; lon: string }>;
    return rows.map((r) => ({ name: r.display_name, lat: Number(r.lat), lon: Number(r.lon) })).filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  } catch (err) {
    console.warn('[place] Nominatim search failed, trying Photon', err);
  }
  // second opinion: Photon, another open geocoder built on OpenStreetMap
  const res = await fetch(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`The place search is unavailable (${res.status}).`);
  const data = (await res.json()) as { features?: Array<{ properties: Record<string, string | undefined>; geometry: { coordinates: [number, number] } }> };
  return (data.features ?? [])
    .map((f) => {
      const p = f.properties;
      const street = [p.housenumber, p.street].filter(Boolean).join(' ');
      const name = [p.name, street, p.city ?? p.county, p.state, p.country].filter(Boolean).join(', ');
      return { name, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
    })
    .filter((r) => r.name && Number.isFinite(r.lat) && Number.isFinite(r.lon));
}

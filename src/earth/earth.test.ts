import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SEA_LEVEL, Structure } from '../core/constants';
import { tileAddress } from '../core/terrain';
import { decodeMvt } from './mvt';
import { buildPlace } from './place';
import { decodePng } from './png';

// ---- tiny encoders for the two tile formats ----

const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n & 127) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const zz = (n: number): number => (n < 0 ? -n * 2 - 1 : n * 2);
const field = (no: number, bytes: number[]): number[] => [...varint((no << 3) | 2), ...varint(bytes.length), ...bytes];
const text = (s: string): number[] => [...new TextEncoder().encode(s)];

interface Feat {
  type: 1 | 2 | 3;
  props: Record<string, string | number>;
  /** absolute points; polygons close themselves */
  pts: Array<[number, number]>;
}

function mvtLayer(name: string, feats: Feat[]): number[] {
  const keys: string[] = [];
  const values: Array<string | number> = [];
  const body: number[] = [...field(1, text(name))];
  for (const f of feats) {
    const tags: number[] = [];
    for (const [k, v] of Object.entries(f.props)) {
      if (!keys.includes(k)) keys.push(k);
      if (!values.includes(v)) values.push(v);
      tags.push(...varint(keys.indexOf(k)), ...varint(values.indexOf(v)));
    }
    const geo: number[] = [];
    let x = 0;
    let y = 0;
    const step = (p: [number, number]): number[] => {
      const d = [...varint(zz(p[0] - x)), ...varint(zz(p[1] - y))];
      [x, y] = p;
      return d;
    };
    geo.push(...varint((1 << 3) | 1), ...step(f.pts[0]));
    if (f.pts.length > 1) {
      geo.push(...varint(((f.pts.length - 1) << 3) | 2));
      for (const p of f.pts.slice(1)) geo.push(...step(p));
    }
    if (f.type === 3) geo.push(...varint((1 << 3) | 7));
    body.push(...field(2, [...field(2, tags), ...varint(3 << 3), f.type, ...field(4, geo)]));
  }
  for (const k of keys) body.push(...field(3, text(k)));
  for (const v of values) body.push(...field(4, typeof v === 'string' ? field(1, text(v)) : [...varint(4 << 3), ...varint(v)]));
  body.push(...varint(5 << 3), ...varint(4096));
  return field(3, body);
}

function png(width: number, height: number, rgb: (x: number, y: number) => [number, number, number]): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw.set(rgb(x, y), y * (width * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type: string, data: Uint8Array): number[] => {
    const len = [data.length >>> 24, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255];
    return [...len, ...text(type), ...data, 0, 0, 0, 0]; // the reader ignores checksums
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, width);
  new DataView(ihdr.buffer).setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ihdr), ...chunk('IDAT', deflateSync(raw)), ...chunk('IEND', new Uint8Array(0))]);
}

describe('tile decoders', () => {
  it('reads vector tile layers, properties and geometry', () => {
    const tile = Uint8Array.from([
      ...mvtLayer('building', [{ type: 3, props: { render_height: 12 }, pts: [[10, 10], [50, 10], [50, 40], [10, 40]] }]),
      ...mvtLayer('poi', [{ type: 1, props: { class: 'school', name: 'Hill School' }, pts: [[30, 20]] }]),
    ]);
    const layers = decodeMvt(tile);
    expect([...layers.keys()]).toEqual(['building', 'poi']);
    const b = layers.get('building')!.features[0];
    expect(b.type).toBe(3);
    expect(b.props.render_height).toBe(12);
    expect(b.parts).toEqual([[10, 10, 50, 10, 50, 40, 10, 40]]);
    expect(layers.get('poi')!.features[0].props).toEqual({ class: 'school', name: 'Hill School' });
    expect(decodeMvt(tile, new Set(['poi'])).has('building')).toBe(false);
  });

  it('reads PNG pixels exactly', async () => {
    const img = await decodePng(png(5, 3, (x, y) => [x * 40, y * 80, 255 - x]));
    expect([img.width, img.height, img.channels]).toEqual([5, 3, 3]);
    expect([...img.data.subarray((2 * 5 + 4) * 3, (2 * 5 + 4) * 3 + 3)]).toEqual([160, 160, 251]);
  });
});

describe('buildPlace', () => {
  // One vector tile's worth of town, repeated in every tile asked for: a road, a house on it, a pond.
  const town = Uint8Array.from([
    ...mvtLayer('transportation', [{ type: 2, props: { class: 'minor' }, pts: [[0, 2048], [4096, 2048]] }]),
    ...mvtLayer('transportation_name', [{ type: 2, props: { class: 'minor', name: 'Mill Lane' }, pts: [[0, 2048], [4096, 2048]] }]),
    ...mvtLayer('building', [{ type: 3, props: { render_height: 6 }, pts: [[1000, 1850], [1300, 1850], [1300, 2010], [1000, 2010]] }]),
    ...mvtLayer('housenumber', [{ type: 1, props: { housenumber: '7' }, pts: [[1150, 1960]] }]),
    ...mvtLayer('water', [{ type: 3, props: { class: 'lake' }, pts: [[2500, 2600], [3300, 2600], [3300, 3300], [2500, 3300]] }]),
    ...mvtLayer('landcover', [{ type: 3, props: { class: 'wood' }, pts: [[200, 200], [900, 200], [900, 900], [200, 900]] }]),
  ]);
  // 120 m everywhere (terrarium encoding: height = R*256 + G + B/256 - 32768)
  const ground = png(256, 256, () => [128, 120, 0]);
  const fetchBytes = async (url: string): Promise<Uint8Array> => {
    if (url.endsWith('/planet')) return new TextEncoder().encode(JSON.stringify({ tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] }));
    return url.endsWith('.png') ? ground : town;
  };

  it('turns map tiles into streets, houses, water and woods', async () => {
    const { terrain: t, stats } = await buildPlace({ lat: 50, lon: 8, metersPerTile: 8, size: 256, fetchBytes });
    expect([t.width, t.rows]).toEqual([256, 256]);
    expect(t.geo).toMatchObject({ kind: 'local', lat: 50, lon: 8, metersPerTile: 8 });
    const count = (a: Uint8Array, v: number): number => a.reduce((n, x) => n + (x === v ? 1 : 0), 0);
    expect(stats.buildings).toBeGreaterThan(0);
    expect(count(t.structure!, Structure.House)).toBeGreaterThan(0);
    expect(count(t.road!, 2)).toBeGreaterThan(200); // the lane crosses the whole map at least once
    expect(count(t.lake, 1)).toBeGreaterThan(50);
    expect(count(t.flora!, 3)).toBeGreaterThan(50);
    // flat ground a step above the sea, lakes level with their shores
    for (let i = 0; i < t.elevation.length; i++) expect(t.elevation[i]).toBe(SEA_LEVEL + 1);
    // nothing is built on roads or water
    for (let i = 0; i < t.elevation.length; i++) {
      if (t.structure![i] === Structure.House) expect(t.road![i] + t.lake[i]).toBe(0);
    }
    // the real outlines travel with the place: a 6 m house on the lane's north side, the lane itself
    const shapes = t.labels!.shapes!;
    expect(shapes.partTop.length).toBe(stats.buildings);
    expect(shapes.partTop[0]).toBe(60);
    expect(shapes.partBase[0]).toBe(0);
    expect(shapes.ringStart[1] - shapes.ringStart[0]).toBe(4); // a rectangle, not a blob of tiles
    const anchor = shapes.partAnchor[0];
    expect(t.structure![anchor]).toBe(Structure.House);
    expect(shapes.covered[anchor]).toBe(1);
    expect(shapes.roadWidth.length).toBeGreaterThan(0);
    expect(shapes.roadWidth[0]).toBe(60); // a 6 m lane, in decimetres
    // the house knows its address
    const world = { ext: { place: t.labels }, width: 256, height_: 256 };
    const numbered = Object.keys(t.labels!.houseNo).map(Number);
    expect(numbered.length).toBeGreaterThan(0);
    expect(tileAddress(world, numbered[0] % 256, Math.floor(numbered[0] / 256))).toBe('7 Mill Lane');
  });
});

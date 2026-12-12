import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { blockColor, blockShape, isVegetation, Shape } from '../core/blocks';
import { Biome, HEIGHT_STEP, SEA_LEVEL, Structure } from '../core/constants';
import { createEmptyWorld } from '../core/world';
import { createVoxelPlace } from '../render/voxels';
import { readRegion, type AnvilChunk, type AnvilSection } from './anvil';
import { convertArnisChunks, convertArnisWorld, type ArnisMeta } from './arnis';

// ---- a tiny NBT / Anvil writer, the mirror of what anvil.ts reads ----

const be = (n: number, bytes: number): number[] => Array.from({ length: bytes }, (_, k) => (n >> ((bytes - 1 - k) * 8)) & 255);
const str = (s: string): number[] => [...be(s.length, 2), ...[...s].map((c) => c.charCodeAt(0))];
const tag = (type: number, name: string, payload: number[]): number[] => [type, ...str(name), ...payload];

function sectionNbt(y: number, palette: Array<[string, Record<string, string>?]>, blocks: number[] | null): number[] {
  const entries = palette.flatMap(([name, props]) => [
    ...tag(8, 'Name', str('minecraft:' + name)),
    ...(props ? tag(10, 'Properties', [...Object.entries(props).flatMap(([k, v]) => tag(8, k, str(v))), 0]) : []),
    0,
  ]);
  const states = [...tag(9, 'palette', [10, ...be(palette.length, 4), ...entries])];
  if (blocks) {
    const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
    const perLong = Math.floor(64 / bits);
    const longs: number[] = [];
    for (let i = 0; i < 4096; i += perLong) {
      let word = 0n;
      for (let k = 0; k < perLong && i + k < 4096; k++) word |= BigInt(blocks[i + k]) << BigInt(k * bits);
      for (let b = 7; b >= 0; b--) longs.push(Number((word >> BigInt(b * 8)) & 255n));
    }
    states.push(...tag(12, 'data', [...be(longs.length / 8, 4), ...longs]));
  }
  return [...tag(1, 'Y', [y & 255]), ...tag(10, 'block_states', [...states, 0]), 0];
}

function regionFile(chunks: Array<{ x: number; z: number; sections: number[][] }>): Uint8Array {
  const header = new Uint8Array(8192);
  const bodies: Uint8Array[] = [];
  let sector = 2;
  for (const c of chunks) {
    const nbt = Uint8Array.from([
      10, 0, 0,
      ...tag(3, 'DataVersion', be(4189, 4)),
      ...tag(3, 'xPos', be(c.x, 4)),
      ...tag(3, 'zPos', be(c.z, 4)),
      ...tag(9, 'sections', [10, ...be(c.sections.length, 4), ...c.sections.flat()]),
      0,
    ]);
    const packed = deflateSync(nbt);
    const body = new Uint8Array(Math.ceil((packed.length + 5) / 4096) * 4096);
    body.set([...be(packed.length + 1, 4), 2], 0);
    body.set(packed, 5);
    const slot = ((c.z & 31) * 32 + (c.x & 31)) * 4;
    header.set([...be(sector, 3), body.length / 4096], slot);
    sector += body.length / 4096;
    bodies.push(body);
  }
  const out = new Uint8Array(8192 + bodies.reduce((n, b) => n + b.length, 0));
  out.set(header);
  let o = 8192;
  for (const b of bodies) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}

describe('reading Minecraft worlds', () => {
  it('reads chunks, palettes and packed block indices', async () => {
    const blocks = new Array(4096).fill(0);
    blocks[(3 * 16 + 5) * 16 + 7] = 1; // x 7, y 3, z 5
    blocks[(15 * 16 + 15) * 16 + 15] = 2;
    const file = regionFile([
      { x: 2, z: 1, sections: [sectionNbt(-4, [['air'], ['stone'], ['oak_stairs', { facing: 'east', half: 'bottom', waterlogged: 'false' }]], blocks), sectionNbt(0, [['bedrock']], null)] },
    ]);
    const chunks = await readRegion(file);
    expect(chunks.length).toBe(1);
    expect([chunks[0].x, chunks[0].z]).toEqual([2, 1]);
    const [low, flat] = chunks[0].sections;
    expect(low.y).toBe(-4);
    expect(low.palette).toEqual(['air', 'stone', 'oak_stairs[facing=east,half=bottom]']);
    expect(low.blocks![(3 * 16 + 5) * 16 + 7]).toBe(1);
    expect(low.blocks![4095]).toBe(2);
    expect(low.blocks!.reduce((n, v) => n + (v ? 1 : 0), 0)).toBe(2);
    expect(flat.palette).toEqual(['bedrock']);
    expect(flat.blocks).toBeNull();
  });

  it('knows what blocks look like', () => {
    expect(blockShape('stone')).toBe(Shape.Full);
    expect(blockShape('oak_stairs[facing=east,half=bottom]')).toBe(Shape.StairE);
    expect(blockShape('stone_brick_slab[type=top]')).toBe(Shape.SlabTop);
    expect(blockShape('oak_fence')).toBe(Shape.Post);
    expect(blockShape('short_grass')).toBe(Shape.None);
    expect(blockColor('waxed_oxidized_copper')).toBe(blockColor('oxidized_copper'));
    expect(blockColor('red_concrete')).not.toBe(blockColor('blue_concrete'));
    expect(blockColor('stone_brick_stairs[facing=north,half=bottom]')).toBe(blockColor('stone_bricks'));
    expect(isVegetation('oak_leaves')).toBe(true);
    expect(isVegetation('bricks')).toBe(false);
  });
});

// ---- a hand-made "Arnis world": 64 x 64 blocks of grass at Y -60, a pond, a road, a house and a tree ----

function miniWorld(): { meta: ArnisMeta; chunks: AnvilChunk[] } {
  const names = ['air', 'bedrock', 'stone', 'grass_block', 'gray_concrete', 'bricks', 'glass', 'oak_log', 'oak_leaves', 'gravel', 'water', 'oak_fence'];
  const id = (n: string): number => names.indexOf(n);
  const chunks: AnvilChunk[] = [];
  for (let cz = 0; cz < 4; cz++) {
    for (let cx = 0; cx < 4; cx++) {
      const blocks = new Uint16Array(4096); // one section: Y -64 .. -49
      const set = (x: number, y: number, z: number, n: string): void => {
        if (x >> 4 === cx && z >> 4 === cz) blocks[((y + 64) * 16 + (z & 15)) * 16 + (x & 15)] = id(n);
      };
      for (let z = cz * 16; z < cz * 16 + 16; z++) {
        for (let x = cx * 16; x < cx * 16 + 16; x++) {
          set(x, -64, z, 'bedrock');
          const hill = x >= 48 ? 2 : 0; // the east side stands two blocks higher
          const pond = x >= 4 && x < 10 && z >= 4 && z < 10;
          for (let y = -63; y <= -62 + hill; y++) set(x, y, z, 'stone');
          if (pond) {
            set(x, -62, z, 'gravel');
            set(x, -61, z, 'water');
          } else set(x, -61 + hill, z, z === 30 ? 'gray_concrete' : 'grass_block');
        }
      }
      // a 4 x 4 brick house, three blocks tall, with a window
      for (let x = 20; x < 24; x++) for (let z = 20; z < 24; z++) for (let y = -60; y <= -58; y++) set(x, y, z, x === 21 && z === 20 && y === -59 ? 'glass' : 'bricks');
      // a tree and a fence post
      for (let y = -60; y <= -57; y++) set(40, y, 40, 'oak_log');
      set(40, -56, 40, 'oak_leaves');
      set(41, -57, 40, 'oak_leaves');
      set(12, -60, 12, 'oak_fence');
      const section: AnvilSection = { y: -4, palette: names, blocks };
      chunks.push({ x: cx, z: cz, sections: [section] });
    }
  }
  return { meta: { minMcX: 0, maxMcX: 63, minMcZ: 0, maxMcZ: 63, minGeoLat: 50, maxGeoLat: 50.0006, minGeoLon: 8, maxGeoLon: 8.0009, scale: 1 }, chunks };
}

describe('converting an Arnis world', () => {
  it('makes the ground into tiles and keeps everything standing on it as blocks', async () => {
    const { meta, chunks } = miniWorld();
    const t = await convertArnisChunks(meta, [chunks]);
    expect([t.width, t.rows]).toEqual([64, 64]);
    expect(t.geo).toMatchObject({ kind: 'local', metersPerTile: 1 });
    const at = (x: number, z: number): number => z * 64 + x;
    const v = t.voxels!;
    // grass at the lowest level, the east side two blocks (ten height levels) higher
    expect(t.elevation[at(30, 10)]).toBe(SEA_LEVEL + 1);
    expect(t.elevation[at(50, 10)]).toBe(SEA_LEVEL + 1 + 2 / HEIGHT_STEP);
    expect(t.biome![at(30, 10)]).toBe(Biome.Grassland);
    expect(v.palette[v.surface[at(30, 10)]]).toBe('grass_block');
    // the pond is water, level with the grass around it
    expect(t.lake[at(6, 6)]).toBe(1);
    expect(t.elevation[at(6, 6)]).toBe(SEA_LEVEL + 1);
    expect(v.kind[at(6, 6)]).toBe(0);
    // the road is paved ground, not a building
    expect(t.road![at(10, 30)]).toBe(2);
    expect(t.structure![at(10, 30)]).toBe(0);
    // the house: a structure for the simulation, three blocks of bricks (and a pane of glass) for the eye
    expect(t.structure![at(22, 22)]).toBe(Structure.House);
    expect(v.kind[at(22, 22)]).toBe(1);
    const run = (x: number, z: number): number[] => [...v.runs.subarray(v.colStart[at(x, z)] * 3, v.colStart[at(x, z) + 1] * 3)];
    expect(run(22, 22)).toEqual([0, 3, v.palette.indexOf('bricks')]);
    expect(run(21, 20)).toEqual([0, 1, v.palette.indexOf('bricks'), 1, 1, v.palette.indexOf('glass'), 2, 1, v.palette.indexOf('bricks')]);
    // the tree is growth, the fence post a fixture
    expect(v.kind[at(40, 40)]).toBe(2);
    expect(t.flora![at(40, 40)]).toBeGreaterThan(0);
    expect(t.structure![at(40, 40)]).toBe(0);
    expect(v.kind[at(12, 12)]).toBe(3);
  });

  it('reads the same world from region files', async () => {
    const { meta, chunks } = miniWorld();
    const file = regionFile(
      chunks.map((c) => ({ x: c.x, z: c.z, sections: c.sections.map((s) => sectionNbt(s.y, s.palette.map((n) => [n] as [string]), [...s.blocks!])) })),
    );
    const a = await convertArnisWorld(meta, [file]);
    const b = await convertArnisChunks(meta, [chunks]);
    expect([...a.elevation]).toEqual([...b.elevation]);
    expect([...a.voxels!.runs]).toEqual([...b.voxels!.runs]);
    expect(a.voxels!.palette).toEqual(b.voxels!.palette);
  });

  it('draws the blocks, and stops drawing what has been razed', async () => {
    const { meta, chunks } = miniWorld();
    const t = await convertArnisChunks(meta, [chunks]);
    const world = createEmptyWorld(1, t.width, t.rows);
    world.height.set(t.elevation);
    world.biome.set(t.biome!);
    world.flora.set(t.flora!);
    world.structure.set(t.structure!);
    world.ext.voxels = t.voxels;
    const place = createVoxelPlace(world)!;
    expect(place.tallest).toBe(5); // the tree
    const count = (cx: number, cy: number): { quads: number; top: number } => {
      let quads = 0;
      let top = 0;
      place.build({ quadLin: (_ax, ay, _az, _bx, by, _bz, _cx, cyy) => { quads++; top = Math.max(top, ay, by, cyy); } }, cx, cy);
      return { quads, top };
    };
    const ground = (SEA_LEVEL + 1) * HEIGHT_STEP;
    const house = count(1, 1); // the house sits in chunk (1, 1)
    // 16 roof faces, and walls merged into tall strips: far fewer faces than the 48 blocks have sides
    expect(house.quads).toBeGreaterThanOrEqual(16 + 12);
    expect(house.quads).toBeLessThan(60);
    expect(house.top - ground).toBeCloseTo(3, 5);
    expect(place.covers(22 * 64 + 22)).toBe(true);
    expect(place.geometry(1, 1)!.getIndex()!.count).toBe(house.quads * 6);
    // raze the house: its columns are gone
    for (let z = 20; z < 24; z++) for (let x = 20; x < 24; x++) world.structure[z * 64 + x] = Structure.Ruin;
    expect(count(1, 1).quads).toBe(0);
    // the tree goes with its flora
    expect(count(2, 2).quads).toBeGreaterThan(0);
    world.flora.fill(0);
    expect(count(2, 2).quads).toBe(0);
    // the ground takes the colour of its blocks
    expect(place.groundColor(30 * 64 + 10)[0]).toBeLessThan(place.groundColor(10 * 64 + 10)[1]); // concrete is greyer than grass is green
  });

  it('reads an aerial photo for driveways and roof colours', async () => {
    const { meta, chunks } = miniWorld();
    let asked: unknown = null;
    const t = await convertArnisChunks(meta, [chunks], {
      photo: async (bounds, w, h) => {
        asked = [bounds, w, h];
        const rgb = new Uint8Array(w * h * 3);
        for (let i = 0; i < w * h; i++) rgb.set([70, 120, 50], i * 3); // lawn everywhere...
        for (let z = 50; z < 56; z++) for (let x = 20; x < 30; x++) rgb.set([205, 203, 196], (z * w + x) * 3); // ...a concrete pad...
        rgb.set([205, 203, 196], (10 * w + 40) * 3); // ...one stray bright pixel...
        for (let z = 20; z < 24; z++) for (let x = 20; x < 24; x++) rgb.set([150, 152, 158], (z * w + x) * 3); // ...and a grey roof on the house
        return rgb;
      },
    });
    expect(asked).toEqual([{ west: 8, north: 50.0006, east: 8.0009, south: 50 }, 64, 64]);
    const world = createEmptyWorld(1, t.width, t.rows);
    world.height.set(t.elevation);
    world.structure.set(t.structure!);
    world.flora.set(t.flora!);
    world.ext.voxels = t.voxels;
    const place = createVoxelPlace(world)!;
    const grass = place.groundColor(45 * 64 + 45);
    expect(grass[1]).toBeGreaterThan(grass[0] * 1.3); // lawn stays the game's grass
    const pad = place.groundColor(52 * 64 + 25);
    expect(Math.abs(pad[0] - pad[1])).toBeLessThan(0.05); // the pad is grey...
    expect(pad[0]).toBeGreaterThan(0.75); // ...and light
    const stray = place.groundColor(10 * 64 + 40);
    expect(stray[1]).toBeGreaterThan(stray[0] * 1.3); // a lone bright pixel is not a driveway
    // the roof: top faces in the photo's grey, walls still brick
    const tops: number[][] = [];
    const sides: number[][] = [];
    place.build({ quadLin: (...a) => void (a[13] > 0.5 ? tops : sides).push([a[15], a[16], a[17]]) }, 1, 1);
    expect(tops.length).toBe(16);
    for (const c of tops) expect(Math.abs(c[0] - c[2])).toBeLessThan(0.08); // grey, where brick is three times redder than blue
    expect(sides.some((c) => c[0] > c[2] * 1.5)).toBe(true);
  });
});

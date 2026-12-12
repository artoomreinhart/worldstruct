// Synthetic world for the render dev harness: no other sim modules needed.

import type { Ctx } from '../../core/api';
import { Biome, MAX_HEIGHT, MOUNTAIN_LEVEL, Resource, SEA_LEVEL, Structure, TIER_POP } from '../../core/constants';
import { EventBus } from '../../core/events';
import { advanceMover, DIRS4, findPath, hasPath, isWater, setPath, type MoveMode } from '../../core/grid';
import { Rng, hash2 } from '../../core/rng';
import type { ArchStyle, Army, Culture, Realm, Religion, Settlement, Unit, UnitKind, World } from '../../core/types';
import { createEmptyWorld } from '../../core/world';

// ---------------------------------------------------------------- noise
const smooth = (t: number): number => t * t * (3 - 2 * t);
function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(x: number, y: number, seed: number, oct = 5): number {
  let amp = 0.5;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += vnoise(x * f, y * f, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

export interface SynthOpts {
  width: number;
  height: number;
  seed: number;
}

export interface Synth {
  ctx: Ctx;
  /** advance fake movers by `dt` real seconds */
  step(dt: number): void;
  effectsTick(dt: number, cx: number, cy: number): void;
}

const EFFECT_KINDS = [
  'meteor', 'lightning', 'fire', 'smoke', 'explosion', 'blessing', 'curse', 'plague', 'rain', 'earthquake',
  'eruption', 'flood', 'tornado', 'battle', 'conversion', 'founding', 'levelup', 'death', 'terraform',
] as const;

export function buildSynth(opts: SynthOpts): Synth {
  const { width: W, height: H, seed } = opts;
  const world = createEmptyWorld(seed, W, H, 'Harness');
  const rng = new Rng(world.rngState);
  const N = W * H;

  // ---------------------------------------------------------------- heights
  const h2 = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = x / W - 0.5;
      const ny = y / H - 0.5;
      const d = Math.sqrt((nx * nx) / 0.2 + (ny * ny) / 0.22);
      const mask = Math.max(0, 1 - Math.pow(d, 1.7));
      const base = fbm(x * 0.035, y * 0.035, seed);
      const detail = fbm(x * 0.11, y * 0.11, seed + 5, 3);
      const ridge = 1 - Math.abs(2 * fbm(x * 0.05 + 40, y * 0.05, seed + 9, 4) - 1);
      let e = base * 0.55 + mask * 0.62 - 0.2 + (detail - 0.5) * 0.12;
      if (e > 0.34) e += Math.pow(ridge, 3) * 0.34 * Math.min(1, (e - 0.3) * 3);
      h2[y * W + x] = e;
    }
  }
  for (let i = 0; i < N; i++) {
    const e = Math.max(0, Math.min(1, h2[i]));
    world.height[i] = Math.min(MAX_HEIGHT, Math.round(e * MAX_HEIGHT));
  }
  // lakes: flatten a disc and its rim
  const lakes: Array<[number, number]> = [];
  for (let tries = 0; tries < 400 && lakes.length < 3; tries++) {
    const x = rng.int(8, W - 9);
    const y = rng.int(8, H - 9);
    const h = world.height[y * W + x];
    if (h >= SEA_LEVEL + 5 && h <= SEA_LEVEL + 14 && lakes.every(([lx, ly]) => Math.hypot(lx - x, ly - y) > 25)) lakes.push([x, y]);
  }
  const lakeTiles = new Set<number>();
  for (const [lx, ly] of lakes) {
    const h0 = world.height[ly * W + lx];
    for (let y = ly - 4; y <= ly + 4; y++) {
      for (let x = lx - 4; x <= lx + 4; x++) {
        const d = Math.hypot(x - lx, y - ly);
        const i = y * W + x;
        if (d <= 2.6) {
          world.height[i] = h0;
          lakeTiles.add(i);
        } else if (d <= 4.2) world.height[i] = Math.max(world.height[i], h0 + (d > 3.4 ? 0 : 1));
      }
    }
  }
  // climate
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const lat = Math.abs(y / H - 0.5) * 2;
      const t = 255 * (1 - lat * 0.95) - Math.max(0, world.height[i] - SEA_LEVEL) * 4 + (fbm(x * 0.05, y * 0.05, seed + 31) - 0.5) * 60;
      world.temperature[i] = Math.max(0, Math.min(255, t));
      world.moisture[i] = Math.max(0, Math.min(255, fbm(x * 0.04 + 7, y * 0.04 + 3, seed + 44) * 330 - 30));
    }
  }
  // water bodies + biomes
  const landAt = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && world.height[y * W + x] >= SEA_LEVEL && !lakeTiles.has(y * W + x);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const h = world.height[i];
      const t = world.temperature[i];
      const m = world.moisture[i];
      let b: number;
      if (lakeTiles.has(i)) b = Biome.Lake;
      else if (h < SEA_LEVEL) {
        b = Biome.Ocean;
        if (h >= SEA_LEVEL - 2 || DIRS4.some(([dx, dy]) => landAt(x + dx, y + dy))) b = Biome.Coast;
      } else if (h >= MOUNTAIN_LEVEL) b = Biome.Mountain;
      else if (h === SEA_LEVEL && DIRS4.some(([dx, dy]) => !landAt(x + dx, y + dy))) b = Biome.Beach;
      else if (t < 30) b = Biome.Ice;
      else if (t < 80) b = m > 120 ? Biome.Taiga : Biome.Tundra;
      else if (t > 195) b = m < 80 ? Biome.Desert : m < 150 ? Biome.Savanna : Biome.Rainforest;
      else if (m < 70) b = Biome.Steppe;
      else if (m < 135) b = Biome.Grassland;
      else if (m < 205 || h > SEA_LEVEL + 2) b = Biome.Forest;
      else b = Biome.Swamp;
      if (h >= MOUNTAIN_LEVEL - 3 && h < MOUNTAIN_LEVEL && b === Biome.Grassland) b = Biome.Steppe;
      world.biome[i] = b;
      // flora
      const r = hash2(x, y, 99);
      let fl = 0;
      switch (b) {
        case Biome.Forest: fl = r < 0.8 ? 2 + (r < 0.4 ? 1 : 0) : 1; break;
        case Biome.Rainforest: fl = 3; break;
        case Biome.Taiga: fl = r < 0.85 ? 2 : 1; break;
        case Biome.Grassland: fl = r < 0.2 ? 1 : r < 0.27 ? 2 : 0; break;
        case Biome.Savanna: fl = r < 0.18 ? 1 : 0; break;
        case Biome.Swamp: fl = r < 0.6 ? 2 : 1; break;
        case Biome.Tundra: fl = r < 0.15 ? 1 : 0; break;
        case Biome.Mountain: fl = r < 0.12 && h < MOUNTAIN_LEVEL + 4 ? 1 : 0; break;
        case Biome.Desert: fl = r < 0.06 ? 1 : 0; break;
        case Biome.Beach: fl = r < 0.12 ? 1 : 0; break;
        case Biome.Steppe: fl = r < 0.1 ? 1 : 0; break;
        case Biome.Wasteland: fl = r < 0.1 ? 1 : 0; break;
      }
      world.flora[i] = fl;
      world.fertility[i] = b === Biome.Grassland ? 200 : b === Biome.Forest ? 140 : b === Biome.Steppe ? 120 : 60;
      // resources
      if (b > Biome.Lake) {
        const rr = hash2(x, y, 123);
        if (rr < 0.045) {
          const pool =
            b === Biome.Mountain ? [Resource.Stone, Resource.Iron, Resource.Copper, Resource.Gold, Resource.Gems] :
            b === Biome.Desert ? [Resource.Salt, Resource.Spices, Resource.Incense] :
            b === Biome.Forest || b === Biome.Taiga ? [Resource.Game, Resource.Furs] :
            b === Biome.Grassland || b === Biome.Steppe ? [Resource.Grain, Resource.Horses, Resource.Wine] :
            [Resource.Stone, Resource.Marble];
          world.resource[i] = pool[Math.floor(hash2(x, y, 124) * pool.length)];
        }
      } else if (b === Biome.Coast && hash2(x, y, 125) < 0.04) world.resource[i] = Resource.Fish;
    }
  }

  // rivers: flow from mountains towards the sea along a distance field
  const dist = new Int16Array(N).fill(9999);
  {
    const q: number[] = [];
    for (let i = 0; i < N; i++) if (world.biome[i] <= Biome.Coast) { dist[i] = 0; q.push(i); }
    for (let qi = 0; qi < q.length; qi++) {
      const i = q[qi];
      const x = i % W;
      const y = (i / W) | 0;
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; q.push(j); }
      }
    }
  }
  const sources: number[] = [];
  for (let tries = 0; tries < 3000 && sources.length < 9; tries++) {
    const x = rng.int(4, W - 5);
    const y = rng.int(4, H - 5);
    const i = y * W + x;
    if (world.height[i] >= SEA_LEVEL + 9 && world.biome[i] > Biome.Lake && dist[i] > 14 && dist[i] < 60 && sources.every((s) => Math.hypot((s % W) - x, ((s / W) | 0) - y) > 14)) sources.push(i);
  }
  for (const src of sources) {
    let cur = src;
    const seen = new Set<number>();
    const path: number[] = [];
    for (let step = 0; step < 200; step++) {
      path.push(cur);
      seen.add(cur);
      if (world.biome[cur] <= Biome.Lake) break;
      const x = cur % W;
      const y = (cur / W) | 0;
      let best = -1;
      let bs = Infinity;
      for (const [dx, dy] of DIRS4) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (seen.has(j)) continue;
        const s = dist[j] + world.height[j] * 0.35 + hash2(nx, ny, 7) * 1.2;
        if (s < bs) { bs = s; best = j; }
      }
      if (best < 0) break;
      cur = best;
    }
    path.forEach((i, k) => {
      if (world.biome[i] > Biome.Lake) world.river[i] = Math.max(world.river[i], k < path.length * 0.35 ? 1 : k < path.length * 0.7 ? 2 : 3);
    });
  }

  // ---------------------------------------------------------------- cultures & religions
  const styles: ArchStyle[] = ['timber', 'marble', 'pagoda', 'adobe', 'stone', 'nordic', 'yurt', 'jungle'];
  const cultureColors = [0x57a64a, 0xd8b44a, 0xd0564a, 0x4a8fd0, 0xa060c0, 0x4ab8b0, 0xd08a40, 0x8a8a8a];
  const cultures: Culture[] = [];
  for (let k = 0; k < 8; k++) {
    const c = {
      id: 100 + k, name: `Culture ${k}`, color: cultureColors[k], parentId: null, heritageId: 100 + k, foundedTick: 0, extinctTick: null,
      originX: 0, originY: 0, ethos: 'communal', values: { militarism: 0, piety: 0, tradition: 0, collectivism: 0, hierarchy: 0, xenophobia: 0, mercantilism: 0 },
      traditions: [], innovations: [], era: 2, archStyle: styles[k], genderLaw: 'equal', skinTone: 0.5, hairTone: 1, population: 1000, ext: {},
    } as Culture;
    cultures.push(c);
    world.cultures.set(c.id, c);
  }
  const faithColors = [0xf0e060, 0xe070c0, 0x70d0f0, 0xa0f070];
  const religions: Religion[] = [];
  for (let k = 0; k < 4; k++) {
    const r = {
      id: 200 + k, name: `Faith ${k}`, adherent: 'Folk', color: faithColors[k], parentId: null, foundedTick: 0, extinctTick: null, founderId: null,
      originX: 0, originY: 0, kind: 'polytheism', deities: [], tenets: [], doctrines: {} as any, organized: true, holySites: [], headId: null,
      fervor: 50, divineFavor: 0, followers: 1000, symbolSeed: k, ext: {},
    } as Religion;
    religions.push(r);
    world.religions.set(r.id, r);
  }

  // ---------------------------------------------------------------- settlements
  const sites: Array<{ x: number; y: number }> = [];
  const okBiome = new Set<number>([Biome.Grassland, Biome.Forest, Biome.Savanna, Biome.Steppe, Biome.Desert, Biome.Taiga, Biome.Beach]);
  for (let tries = 0; tries < 20000 && sites.length < 10; tries++) {
    const x = rng.int(10, W - 11);
    const y = rng.int(10, H - 11);
    const i = y * W + x;
    const h = world.height[i];
    if (!okBiome.has(world.biome[i]) || h < SEA_LEVEL + 1 || h > SEA_LEVEL + 11 || world.river[i]) continue;
    // want a roughly flat neighbourhood
    let flat = true;
    for (let dy = -3; dy <= 3 && flat; dy++) for (let dx = -3; dx <= 3; dx++) if (Math.abs(world.height[(y + dy) * W + x + dx] - h) > 2) { flat = false; break; }
    if (!flat) continue;
    const minD = 24 - Math.min(10, tries / 2000);
    if (sites.every((s) => Math.hypot(s.x - x, s.y - y) > minD)) sites.push({ x, y });
  }
  const tiers = [4, 3, 3, 2, 2, 2, 1, 1, 0, 1];
  const radiusByTier = [3, 4, 5, 6, 8];
  const settlements: Settlement[] = sites.map((p, k) => {
    const tier = tiers[k] ?? 1;
    const s = {
      id: 1 + k, name: ['Avalon', 'Brightwater', 'Corvale', 'Duskmoor', 'Eldermere', 'Fairhaven', 'Greywick', 'Highmark', 'Ironford', 'Jadehollow'][k],
      x: p.x, y: p.y, foundedTick: 0, realmId: 0, pop: Math.round(TIER_POP[tier] * (1.1 + rng.next() * 0.8)) || 80, tier,
      cultures: {}, religions: {}, food: 100, wealth: 100, taxIncome: 1, manpower: 50, manpowerMax: 100, prosperity: 50,
      unrest: Math.round(rng.next() * 90), devastation: 0, development: 50, fortLevel: 0, garrison: 0, tiles: [], buildings: new Array(21).fill(0),
      occupiedBy: null, siegedBy: null, plague: null, tradeLinks: [], isHolySiteOf: [], mods: [], ext: {},
    } as Settlement;
    world.settlements.set(s.id, s);
    return s;
  });

  // realms: 0 kingdom (+ vassal 1), 2, 3
  const realmDefs = [
    { name: 'Avaria', color: 0xd8403a, sids: [0, 3, 6], liege: null as number | null },
    { name: 'Marrow', color: 0xe8963a, sids: [1, 4], liege: 1 },
    { name: 'Corvane', color: 0x3a74e0, sids: [2, 5, 8], liege: null },
    { name: 'Veyra', color: 0x9a52d8, sids: [7, 9], liege: null },
  ];
  const realms: Realm[] = realmDefs.map((d, k) => {
    const r = {
      id: 1 + k, name: d.name, color: d.color, foundedTick: 0, destroyedTick: null, rulerId: null, capitalId: (d.sids[0] ?? 0) + 1,
      settlementIds: d.sids.filter((i) => settlements[i]).map((i) => settlements[i].id), liegeId: d.liege, vassalIds: [], rank: k === 0 ? 3 : 2,
      government: 'feudal', succession: 'primogeniture', genderLaw: 'equal', centralization: 1, tolerance: 1, cultureId: 100 + k, religionId: 200 + (k % 4),
      treasury: 0, income: 0, stability: 50, legitimacy: 50, prestige: 0, relations: {}, claims: [], warIds: [], factions: [], council: {}, landless: false, mods: [], ext: {},
    } as Realm;
    world.realms.set(r.id, r);
    return r;
  });
  realms[0].vassalIds.push(2);
  for (const r of realms) for (const sid of r.settlementIds) {
    const s = world.settlements.get(sid)!;
    s.realmId = r.id;
    const k = r.id - 1;
    s.cultures = { [100 + k]: 0.75, [100 + ((k + 3) % 8)]: 0.25 };
    s.religions = { [200 + (k % 4)]: 0.8, [200 + ((k + 1) % 4)]: 0.2 };
  }
  // a mixed-culture frontier town
  if (settlements[4]) settlements[4].cultures = { 105: 0.55, 101: 0.45 };

  // ownership (weighted voronoi)
  const wd = (s: Settlement, x: number, y: number) => Math.hypot(s.x - x, s.y - y) / (radiusByTier[s.tier] + 1.5);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (world.biome[i] <= Biome.Lake) continue;
      let best: Settlement | null = null;
      let bd = 1;
      for (const s of settlements) {
        const d = wd(s, x, y);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) { world.owner[i] = best.id; best.tiles.push(i); }
    }
  }

  // structures
  const place = (i: number, st: number, lvl: number) => {
    world.structure[i] = st;
    world.structureVariant[i] = lvl;
  };
  for (const s of settlements) {
    const R = radiusByTier[s.tier] + 1.5;
    const tiles = s.tiles
      .filter((i) => !world.river[i] && world.biome[i] !== Biome.Mountain)
      .sort((a, b) => Math.hypot((a % W) - s.x, ((a / W) | 0) - s.y) - Math.hypot((b % W) - s.x, ((b / W) | 0) - s.y));
    const centre = s.y * W + s.x;
    place(centre, Structure.Palace, Math.min(3, s.tier));
    const specials = [Structure.Temple, Structure.Market, Structure.Workshop, Structure.Granary, Structure.Shrine, Structure.Library, Structure.Barracks, Structure.Monument];
    const nSpecial = Math.min(specials.length, 2 + s.tier * 2);
    let si = 0;
    let towerLeft = s.tier >= 2 ? 2 : 0;
    let tombLeft = s.tier >= 3 ? 1 : 0;
    let docks = 0;
    for (const i of tiles) {
      if (i === centre) continue;
      const x = i % W;
      const y = (i / W) | 0;
      const d = Math.hypot(x - s.x, y - s.y);
      const r = hash2(x, y, 321);
      const coastal = DIRS4.some(([dx, dy]) => isWater(world, (y + dy) * W + x + dx));
      if (coastal && docks < 1 + (s.tier > 1 ? 1 : 0) && s.tier >= 1 && d > 1.5) { place(i, Structure.Dock, Math.min(2, s.tier)); docks++; continue; }
      if (si < nSpecial && d <= R * 0.5) { place(i, specials[si++], Math.min(3, Math.max(0, s.tier - 1 + (r < 0.3 ? 1 : 0)))); continue; }
      if (d <= R * 0.5) { if (r < 0.7) place(i, Structure.House, Math.min(3, Math.floor(r * (s.tier + 1.5)))); continue; }
      if (d <= R * 0.78) {
        if (r < 0.3) place(i, Structure.House, Math.min(2, s.tier));
        else if (r < 0.62) place(i, Structure.Farm, 0);
        continue;
      }
      if (towerLeft > 0 && r < 0.12) { place(i, towerLeft === 2 ? Structure.Fort : Structure.Tower, 1); towerLeft--; continue; }
      if (tombLeft > 0 && r < 0.1) { place(i, Structure.Tomb, 0); tombLeft--; continue; }
      if (world.biome[i] === Biome.Forest && r < 0.12) { place(i, Structure.LumberCamp, 0); continue; }
      if (r < 0.38) place(i, Structure.Farm, 0);
      else if (r < 0.5) place(i, Structure.Pasture, 0);
    }
    // a mine in nearby hills
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
      const x = s.x + dx;
      const y = s.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (world.owner[i] === s.id && world.biome[i] === Biome.Mountain && !world.structure[i] && s.tier >= 1 && hash2(x, y, 5) < 0.08) place(i, Structure.Mine, 1);
    }
  }
  // a holy site and some ruins in the wilds
  for (let tries = 0, k = 0; tries < 4000 && k < 6; tries++) {
    const x = rng.int(4, W - 5);
    const y = rng.int(4, H - 5);
    const i = y * W + x;
    if (world.biome[i] > Biome.Lake && world.biome[i] !== Biome.Mountain && !world.structure[i] && world.owner[i] < 0 && !world.river[i]) {
      place(i, k < 2 ? Structure.HolySite : Structure.Ruin, 0);
      k++;
    }
  }
  // roads: street crosses and links between neighbouring settlements
  const roadOk = (i: number) => world.biome[i] > Biome.Lake && !world.structure[i];
  for (const s of settlements) {
    for (const [dx, dy] of DIRS4) {
      for (let k = 1; k <= 2 + s.tier; k++) {
        const i = (s.y + dy * k) * W + s.x + dx * k;
        if (i >= 0 && i < N && roadOk(i)) world.road[i] = s.tier >= 2 ? 2 : 1;
      }
    }
  }
  for (let a = 0; a < settlements.length; a++) {
    for (let b = a + 1; b < settlements.length; b++) {
      const A = settlements[a];
      const B = settlements[b];
      if (Math.hypot(A.x - B.x, A.y - B.y) > 38) continue;
      const p = findPath(world, A.x, A.y, B.x, B.y, { mode: 'land', maxNodes: 12000 });
      if (!p) continue;
      for (const i of p) if (roadOk(i)) world.road[i] = Math.max(world.road[i], A.tier + B.tier >= 5 ? 2 : 1);
    }
  }
  // fires near the third settlement
  {
    const s = settlements[1] ?? settlements[0];
    let n = 0;
    for (let dy = -6; dy <= 6 && n < 14; dy++) for (let dx = -6; dx <= 6 && n < 14; dx++) {
      const i = (s.y + dy) * W + s.x + dx;
      if (i < 0 || i >= N || world.biome[i] <= Biome.Lake) continue;
      if (Math.hypot(dx, dy) > 4.5 && Math.hypot(dx, dy) < 6.5 && hash2(s.x + dx, s.y + dy, 77) < 0.5) { world.fire[i] = 200; n++; }
    }
  }

  // ---------------------------------------------------------------- movers
  const mkMover = (x: number, y: number) => ({ x, y, px: x, py: y, path: [] as number[], pathIndex: 0, facing: 0 });
  const landTiles: number[] = [];
  const waterTiles: number[] = [];
  for (let i = 0; i < N; i++) {
    if (world.biome[i] > Biome.Lake) landTiles.push(i);
    else if (world.biome[i] <= Biome.Coast) waterTiles.push(i);
  }
  const pickNear = (list: number[], cx: number, cy: number, r: number): number => {
    for (let t = 0; t < 400; t++) {
      const i = list[Math.floor(rng.next() * list.length)];
      if (Math.hypot((i % W) - cx, ((i / W) | 0) - cy) <= r) return i;
    }
    return list[Math.floor(rng.next() * list.length)];
  };
  const mode = new Map<number, MoveMode>();
  const wait = new Map<number, number>();
  let nid = 5000;
  for (let k = 0; k < 14; k++) {
    const home = settlements[k % settlements.length];
    const ti = pickNear(landTiles, home.x, home.y, 12);
    const a = {
      ...mkMover(ti % W, (ti / W) | 0), id: nid++, realmId: home.realmId, name: 'Army ' + k, soldiers: [40, 120, 400, 1200, 3500, 9000][k % 6], morale: 80, quality: 1,
      leaderId: null, state: 'marching', warId: null, targetSettlementId: null, siegeProgress: 0, homeSettlementId: home.id, isRebel: k === 9, embarked: false, ext: {},
    } as Army;
    world.armies.set(a.id, a);
    mode.set(a.id, 'land');
  }
  const armyList = Array.from(world.armies.values());
  // one sieging, one fighting, one embarked
  if (settlements[2]) {
    const s = settlements[2];
    const a = armyList[0];
    const ti = pickNear(landTiles, s.x, s.y, 3);
    a.x = a.px = ti % W; a.y = a.py = (ti / W) | 0; a.state = 'sieging'; a.targetSettlementId = s.id; a.realmId = 1; a.soldiers = 3000;
    s.siegedBy = a.id; s.occupiedBy = null;
    a.path = []; mode.delete(a.id);
    const b = armyList[1];
    const tj = pickNear(landTiles, s.x, s.y, 5);
    b.x = b.px = tj % W; b.y = b.py = (tj / W) | 0; b.state = 'fighting'; b.realmId = 3; mode.delete(b.id);
    const c = armyList[2];
    const wi = waterTiles[Math.floor(rng.next() * waterTiles.length)];
    c.x = c.px = wi % W; c.y = c.py = (wi / W) | 0; c.embarked = true; mode.set(c.id, 'water');
  }
  const unitKinds: Array<[UnitKind, number]> = [
    ['settler', 3], ['caravan', 4], ['missionary', 3], ['refugee', 3], ['pilgrim', 3], ['ship', 4], ['herd', 10], ['predator', 4], ['monster', 2],
  ];
  for (const [kind, count] of unitKinds) {
    for (let k = 0; k < count; k++) {
      const home = settlements[(k * 2 + kind.length) % settlements.length];
      const list = kind === 'ship' ? waterTiles : landTiles;
      const ti = kind === 'herd' || kind === 'predator' || kind === 'monster' ? pickNear(list, rng.int(20, W - 20), rng.int(20, H - 20), 100) : pickNear(list, home.x, home.y, 14);
      const u = {
        ...mkMover(ti % W, (ti / W) | 0), id: nid++, kind, ownerModule: 'harness', realmId: kind === 'herd' || kind === 'predator' || kind === 'monster' ? null : home.realmId,
        cultureId: null, religionId: 200 + (k % 4), count: 5, fromSettlementId: null, toSettlementId: null, targetTile: -1, variant: k, ext: {},
      } as Unit;
      world.units.set(u.id, u);
      mode.set(u.id, kind === 'ship' ? 'water' : 'land');
    }
  }

  const retarget = (m: Army | Unit, md: MoveMode) => {
    const home = settlements[Math.floor(rng.next() * settlements.length)];
    const list = md === 'water' ? waterTiles : landTiles;
    const wide = 'kind' in m && (m.kind === 'herd' || m.kind === 'predator');
    const ti = pickNear(list, wide ? m.x : home.x, wide ? m.y : home.y, wide ? 9 : 26);
    const p = findPath(world, m.x, m.y, ti % W, (ti / W) | 0, { mode: md, maxNodes: 6000 });
    setPath(m, p);
  };

  let acc = 0;
  const effTimer = { t: 1.0, k: 0 };
  return {
    ctx: {
      world,
      rng,
      events: new EventBus(),
      api: {} as any,
      addSystem() {},
      settlementsDue: () => [],
      newId: () => world.nextId++,
      chronicle() {},
      spawnTribe: () => null,
    },
    step(dt: number) {
      acc += dt * 14;
      while (acc >= 1) {
        acc -= 1;
        world.tick++;
        for (const m of [...world.armies.values(), ...world.units.values()] as Array<Army | Unit>) {
          const md = mode.get(m.id);
          if (!md) continue;
          if (hasPath(m)) {
            const spd = 'kind' in m ? (m.kind === 'ship' ? 0.5 : m.kind === 'monster' ? 0.2 : 0.35) : 0.45;
            advanceMover(world, m, spd, md);
          } else {
            const wt = (wait.get(m.id) ?? 0) - 1;
            if (wt <= 0) { retarget(m, md); wait.set(m.id, 6 + Math.floor(rng.next() * 30)); } else wait.set(m.id, wt);
          }
        }
      }
    },
    effectsTick(dt: number, cx: number, cy: number) {
      effTimer.t -= dt;
      if (effTimer.t > 0) return;
      effTimer.t = 2.2;
      const kind = EFFECT_KINDS[effTimer.k++ % EFFECT_KINDS.length];
      const x = Math.max(2, Math.min(W - 3, cx + (rng.next() - 0.5) * 14));
      const y = Math.max(2, Math.min(H - 3, cy + (rng.next() - 0.5) * 10));
      (this as unknown as Synth).ctx.events.emit('effect', { kind, x, y, radius: 3 + rng.next() * 3 });
    },
  };
}

export type { World };

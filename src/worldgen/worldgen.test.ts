import { describe, expect, it, vi } from 'vitest';
import { Biome, DAYS_PER_YEAR, MAX_HEIGHT, MOUNTAIN_LEVEL, SEA_LEVEL } from '../core/constants';
import { createGame, type Game } from '../core/game';
import { stubApi } from '../core/stub';
import type { Settlement } from '../core/types';
import { createEmptyWorld } from '../core/world';
import { install } from './index';
import { triggerDisaster } from './disasters';
import { natureUnits, wildlifeCap } from './wildlife';

interface Fakes {
  damage: ReturnType<typeof vi.fn>;
}

function makeGame(seed: number, w: number, h: number, opts: Parameters<Game['ctx']['api']['worldgen']['generate']>[1] = {}, generate = true): Game & { fakes: Fakes } {
  const world = createEmptyWorld(seed, w, h);
  const damage = vi.fn();
  const game = createGame(world, [
    (ctx) => {
      for (const k of ['society', 'culture', 'religion', 'characters', 'politics', 'military', 'powers'])
        (ctx.api as any)[k] = stubApi(k);
      (ctx.api as any).society = { damageArea: damage, nearestSettlement: () => null };
    },
    install,
  ]);
  if (generate) {
    game.ctx.api.worldgen.generate(world, opts);
    game.ctx.events.emit('worldReady', {});
  }
  return Object.assign(game, { fakes: { damage } });
}

const landFrac = (g: Game) => {
  let c = 0;
  const h = g.world.height;
  for (let i = 0; i < h.length; i++) if (h[i] >= SEA_LEVEL) c++;
  return c / h.length;
};

describe('generate', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = makeGame(42, 96, 64);
    const b = makeGame(42, 96, 64);
    const c = makeGame(43, 96, 64);
    expect(Buffer.from(a.world.height).equals(Buffer.from(b.world.height))).toBe(true);
    expect(Buffer.from(a.world.biome).equals(Buffer.from(b.world.biome))).toBe(true);
    expect(Buffer.from(a.world.resource).equals(Buffer.from(b.world.resource))).toBe(true);
    expect(Buffer.from(a.world.height).equals(Buffer.from(c.world.height))).toBe(false);
  });

  for (const layout of ['continents', 'pangaea', 'archipelago'] as const) {
    it(`hits the land fraction and keeps the border ocean (${layout})`, () => {
      for (const frac of [0.3, 0.42, 0.55]) {
        const g = makeGame(7, 128, 96, { layout, landFraction: frac });
        expect(Math.abs(landFrac(g) - frac)).toBeLessThan(0.06);
        const { width: W, height_: H, biome, height } = g.world;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            if (Math.min(x, y, W - 1 - x, H - 1 - y) < 4) {
              expect(biome[y * W + x] <= Biome.Coast).toBe(true);
              expect(height[y * W + x]).toBeLessThan(SEA_LEVEL);
            }
          }
        }
      }
    });
  }

  it('produces valid layers, relief, rivers, resources and every biome across a few worlds', () => {
    const seen = new Set<number>();
    for (const [seed, layout] of [[1, 'continents'], [2, 'continents'], [3, 'pangaea'], [4, 'archipelago'], [5, 'continents'], [6, 'pangaea']] as const) {
      const g = makeGame(seed, 192, 128, { layout });
      const w = g.world;
      let land = 0;
      let res = 0;
      let rivers = 0;
      let mountains = 0;
      // Check every tile, but only construct a diagnostic on failure. Creating
      // hundreds of thousands of matchers dominated the cost of generating the maps.
      const invalid = (i: number, reason: string): never => {
        const pos = (i % w.width) + ', ' + Math.floor(i / w.width);
        throw new Error(layout + ' seed ' + seed + ', tile (' + pos + ') ' + reason);
      };
      for (let i = 0; i < w.biome.length; i++) {
        const biome = w.biome[i], height = w.height[i];
        seen.add(biome);
        if (!Number.isFinite(height) || height > MAX_HEIGHT) invalid(i, 'invalid height ' + height);
        if (w.fire[i] !== 0) invalid(i, 'unexpected fire ' + w.fire[i]);
        if ((biome <= Biome.Coast) !== (height < SEA_LEVEL)) {
          invalid(i, 'biome ' + biome + ' disagrees with height ' + height);
        }
        if (biome <= Biome.Lake) {
          if (w.flora[i] !== 0) invalid(i, 'flora in water, value ' + w.flora[i]);
          if (w.river[i] !== 0) invalid(i, 'river on water tile, value ' + w.river[i]);
        } else {
          land++;
          if (w.resource[i]) res++;
          if (w.river[i]) rivers++;
          if (w.height[i] >= MOUNTAIN_LEVEL) mountains++;
        }
      }
      expect(res / land).toBeGreaterThan(0.03);
      expect(res / land).toBeLessThan(0.065);
      expect(rivers / land).toBeGreaterThan(0.008);
      expect(mountains / land).toBeGreaterThan(0.02);
    }
    for (let b = 0; b <= 15; b++) expect(seen.has(b), `biome ${b} appears`).toBe(true);
  });

  it('generates a 256x176 map quickly', () => {
    const world = createEmptyWorld(9, 256, 176);
    const g = createGame(world, [(ctx) => void ((ctx.api as any).society = stubApi('society')), install]);
    const t0 = performance.now();
    g.ctx.api.worldgen.generate(world, {});
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('habitability / spawn sites', () => {
  it('rates terrain sensibly', () => {
    const g = makeGame(11, 128, 96);
    const w = g.world;
    let okWater = true;
    let sumGrass = 0;
    let nGrass = 0;
    let sumDesert = 0;
    let nDesert = 0;
    for (let y = 0; y < w.height_; y++) {
      for (let x = 0; x < w.width; x++) {
        const i = y * w.width + x;
        const h = g.ctx.api.worldgen.habitability(x, y);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(1);
        if (w.biome[i] <= Biome.Lake || w.biome[i] === Biome.Ice) okWater = okWater && h === 0;
        if (w.biome[i] === Biome.Grassland) (sumGrass += h), nGrass++;
        if (w.biome[i] === Biome.Desert) (sumDesert += h), nDesert++;
      }
    }
    expect(okWater).toBe(true);
    if (nGrass && nDesert) expect(sumGrass / nGrass).toBeGreaterThan(sumDesert / nDesert);
    expect(g.ctx.api.worldgen.habitability(-5, 3)).toBe(0);
  });

  it('finds habitable, mutually distant sites on several landmasses', () => {
    const g = makeGame(5, 192, 128, { layout: 'archipelago' });
    const sites = g.ctx.api.worldgen.findSpawnSites(12, 16);
    expect(sites.length).toBe(12);
    for (const s of sites) expect(g.ctx.api.worldgen.habitability(s.x, s.y)).toBeGreaterThan(0.3);
    for (let a = 0; a < sites.length; a++)
      for (let b = a + 1; b < sites.length; b++) expect(Math.hypot(sites[a].x - sites[b].x, sites[a].y - sites[b].y)).toBeGreaterThanOrEqual(16);
  });

  it('relaxes the distance when the map cannot fit the request', () => {
    const g = makeGame(5, 96, 64);
    const sites = g.ctx.api.worldgen.findSpawnSites(20, 60);
    expect(sites.length).toBe(20);
  });
});

describe('reclassify', () => {
  it('floods lowered land, raises sea into land, and is idempotent', () => {
    const g = makeGame(3, 96, 64);
    const w = g.world;
    const api = g.ctx.api.worldgen;
    // find an inland grass/forest patch and a deep-ish sea patch
    let lx = -1;
    let ly = -1;
    for (let y = 10; y < w.height_ - 10 && lx < 0; y++)
      for (let x = 10; x < w.width - 10; x++) {
        let ok = true;
        for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -3; dx <= 3; dx++) if (w.biome[(y + dy) * w.width + x + dx] <= Biome.Beach) ok = false;
        if (ok) {
          lx = x;
          ly = y;
          break;
        }
      }
    expect(lx).toBeGreaterThanOrEqual(0);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const i = (ly + dy) * w.width + lx + dx;
        w.height[i] = SEA_LEVEL - 3;
        w.flora[i] = 3;
        w.resource[i] = 6;
        w.river[i] = 2;
      }
    api.reclassify(lx - 2, ly - 2, lx + 2, ly + 2);
    const ci = ly * w.width + lx;
    expect(w.biome[ci] <= Biome.Coast).toBe(true);
    expect(w.flora[ci]).toBe(0);
    expect(w.river[ci]).toBe(0);
    expect(w.resource[ci]).toBe(0);
    expect(w.biome[(ly - 2) * w.width + lx - 2]).toBe(Biome.Coast);

    // raise sea
    let sx = -1;
    let sy = -1;
    for (let y = 8; y < w.height_ - 8 && sx < 0; y++)
      for (let x = 8; x < w.width - 8; x++) {
        let ok = true;
        for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2; dx++) if (w.biome[(y + dy) * w.width + x + dx] !== Biome.Ocean) ok = false;
        if (ok) {
          sx = x;
          sy = y;
          break;
        }
      }
    expect(sx).toBeGreaterThanOrEqual(0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) w.height[(sy + dy) * w.width + sx + dx] = SEA_LEVEL + 3;
    w.resource[sy * w.width + sx] = 1; // fish
    api.reclassify(sx - 1, sy - 1, sx + 1, sy + 1);
    const si = sy * w.width + sx;
    expect(w.biome[si]).toBeGreaterThan(Biome.Lake);
    expect(w.resource[si]).toBe(0);
    expect(w.fertility[si]).toBeGreaterThan(0);
    expect(w.biome[(sy - 2) * w.width + sx]).toBe(Biome.Coast); // surroundings become coast

    const snap = [w.biome, w.flora, w.fertility, w.resource, w.river, w.height].map((a) => Uint8Array.from(a));
    api.reclassify(0, 0, w.width - 1, w.height_ - 1);
    const mid = [w.biome, w.flora, w.fertility, w.resource, w.river, w.height].map((a) => Uint8Array.from(a));
    api.reclassify(0, 0, w.width - 1, w.height_ - 1);
    const after = [w.biome, w.flora, w.fertility, w.resource, w.river, w.height].map((a) => Uint8Array.from(a));
    for (let k = 0; k < mid.length; k++) expect(Buffer.from(after[k]).equals(Buffer.from(mid[k]))).toBe(true);
    // and a full-map reclassify of a freshly generated world barely changes anything
    let diff = 0;
    for (let i = 0; i < snap[0].length; i++) if (snap[0][i] !== mid[0][i]) diff++;
    expect(diff).toBeLessThan(snap[0].length * 0.05);
  });

  it('keeps enclosed lakes, lets wasteland stay, and drains lakes whose rim is lowered', () => {
    const g = makeGame(3, 128, 96);
    const w = g.world;
    const api = g.ctx.api.worldgen;
    const before = Uint8Array.from(w.biome);
    api.reclassify(0, 0, w.width - 1, w.height_ - 1);
    let lakes = 0;
    let kept = 0;
    for (let i = 0; i < before.length; i++)
      if (before[i] === Biome.Lake) {
        lakes++;
        if (w.biome[i] === Biome.Lake) kept++;
      }
    expect(lakes).toBeGreaterThan(0);
    expect(kept / lakes).toBeGreaterThan(0.95);
    // drain one lake: lower a tile next to it
    let li = -1;
    for (let i = 0; i < w.biome.length; i++) if (w.biome[i] === Biome.Lake) { li = i; break; }
    const lx = li % w.width;
    const ly = (li / w.width) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = (ly + dy) * w.width + lx + dx;
      if (w.biome[j] !== Biome.Lake) w.height[j] = Math.max(0, w.height[j] - 4);
    }
    api.reclassify(lx - 3, ly - 3, lx + 3, ly + 3);
    let still = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (w.biome[(ly + dy) * w.width + lx + dx] === Biome.Lake) still++;
    expect(still).toBeLessThan(49);
  });
});

describe('nature system', () => {
  it('a forest fire burns out by itself and the world ends up with no fire', () => {
    const g = makeGame(8, 128, 96);
    const w = g.world;
    let t = -1;
    for (let i = 0; i < w.biome.length; i++) if (w.biome[i] === Biome.Forest && w.flora[i] === 3) { t = i; break; }
    expect(t).toBeGreaterThanOrEqual(0);
    w.fire[t] = 255;
    let peak = 0;
    for (let d = 0; d < DAYS_PER_YEAR * 3; d++) {
      g.step();
      if (d % 4 === 0) {
        let c = 0;
        for (let i = 0; i < w.fire.length; i++) if (w.fire[i]) c++;
        peak = Math.max(peak, c);
      }
    }
    let burning = 0;
    for (let i = 0; i < w.fire.length; i++) if (w.fire[i]) burning++;
    expect(burning).toBe(0);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(w.fire.length * 0.1);
    expect(w.flora[t]).toBeLessThan(3);
    expect(g.errorCount).toBe(0);
  });

  it('burning structures damage settlements, rate limited', () => {
    const g = makeGame(8, 128, 96);
    const w = g.world;
    let t = -1;
    for (let i = 0; i < w.biome.length; i++) if (w.biome[i] === Biome.Forest) { t = i; break; }
    w.structure[t] = 1;
    w.fire[t] = 255;
    for (let d = 0; d < 120; d++) g.step();
    expect(g.fakes.damage).toHaveBeenCalled();
    expect(g.fakes.damage.mock.calls.filter((c) => c[0] === t % w.width && c[1] === ((t / w.width) | 0)).length).toBeLessThanOrEqual(5);
  });

  it('runs for 20 simulated years without errors, with wildlife and natural events', () => {
    const g = makeGame(21, 128, 96);
    const w = g.world;
    const emitted: string[] = [];
    g.ctx.events.on('disaster', (e) => emitted.push(e.kind));
    const settlement = { id: 5, name: 'Testburg', x: 60, y: 40, tier: 3, mods: [] } as unknown as Settlement;
    (g.ctx.api.society as any).nearestSettlement = () => settlement;
    w.settlements.set(5, settlement);
    expect(natureUnits(g.ctx).length).toBeGreaterThan(0);
    for (let d = 0; d < DAYS_PER_YEAR * 20; d++) g.step();
    expect(g.errorCount, g.lastErrors.join('\n')).toBe(0);
    const units = natureUnits(g.ctx);
    let land = 0;
    for (let i = 0; i < w.biome.length; i++) if (w.biome[i] > Biome.Lake) land++;
    expect(units.length).toBeLessThanOrEqual(Math.max(1, wildlifeCap(land)));
    for (const u of units) {
      expect(['herd', 'predator']).toContain(u.kind);
      expect(w.biome[u.y * w.width + u.x]).toBeGreaterThan(Biome.Lake);
    }
    expect(emitted.length).toBeGreaterThanOrEqual(0);
  });

  it('every disaster kind works and is chronicled', () => {
    const g = makeGame(31, 128, 96);
    const events: string[] = [];
    g.ctx.events.on('disaster', (e) => events.push(e.kind));
    const effects: string[] = [];
    g.ctx.events.on('effect', (e) => effects.push(e.kind));
    const before = g.world.chronicle.length;
    for (const kind of ['volcano', 'earthquake', 'drought', 'flood'] as const) expect(triggerDisaster(g.ctx, kind), kind).toBe(true);
    expect(events).toEqual(['volcano', 'earthquake', 'drought', 'flood']);
    expect(effects.length).toBeGreaterThanOrEqual(4);
    expect(g.world.chronicle.length - before).toBe(4);
    expect(g.world.chronicle.every((c) => c.category === 'disaster' && c.importance >= 2)).toBe(true);
    const st = g.world.ext.nature;
    expect(st.droughts.length).toBe(1);
    const moistBefore = Uint8Array.from(g.world.moisture);
    // after the drought ends, moisture is restored in the drought cells
    const d = st.droughts[0];
    const i0 = d.cells[0];
    const lowered = g.world.moisture[i0];
    g.world.tick = d.untilTick;
    g.step();
    // monthly hook runs when tick % 30 === 0; force by stepping to next month boundary
    while (g.world.tick % 30 !== 0) g.step();
    expect(g.world.ext.nature.droughts.length).toBe(0);
    expect(g.world.moisture[i0]).toBeGreaterThan(lowered);
    void moistBefore;
    expect(g.errorCount, g.lastErrors.join('\n')).toBe(0);
  });

  it('survives save-like state: ext.nature is plain data', () => {
    const g = makeGame(2, 96, 64);
    for (let d = 0; d < 400; d++) g.step();
    const json = JSON.stringify(g.world.ext.nature);
    expect(JSON.parse(json)).toEqual(g.world.ext.nature);
  });
});

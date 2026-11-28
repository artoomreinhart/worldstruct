import { describe, expect, it } from 'vitest';
import { Biome, Structure } from '../core/constants';
import { makeTestGame } from '../core/testing';
import type { Game } from '../core/game';
import type { Id, Realm, Settlement } from '../core/types';
import { install } from './index';

function setup(opts: { habitability?: number; size?: number } = {}): Game {
  const game = makeTestGame([install], { width: opts.size ?? 64, height: opts.size ?? 64 });
  const api = game.ctx.api as any;
  let n = 0;
  api.culture = { name: () => `Place${n++}`, modifier: () => 0, acceptance: () => 1 };
  api.religion = { modifier: () => 0, hostility: () => 0 };
  api.worldgen = { habitability: () => opts.habitability ?? 0.8 };
  api.military = { areAtWar: () => false };
  game.world.cultures.set(1, { id: 1, era: 1, ethos: 'communal' } as any);
  return game;
}

function addRealm(game: Game, id: Id = 100): Realm {
  const realm = {
    id,
    name: 'Testia',
    destroyedTick: null,
    capitalId: -1,
    settlementIds: [],
    mods: [],
    stability: 60,
    tolerance: 1,
    cultureId: 1,
    religionId: 1,
    warIds: [],
    ext: {},
  } as unknown as Realm;
  game.world.realms.set(id, realm);
  return realm;
}

function found(game: Game, x: number, y: number, pop = 100, realmId: Id = 100): Settlement | null {
  return game.ctx.api.society.foundSettlement({ x, y, realmId, cultureId: 1, religionId: 1, pop });
}

function run(game: Game, years: number): void {
  for (let i = 0; i < years * 360; i++) game.step();
  expect(game.lastErrors).toEqual([]);
}

function checkConsistent(game: Game): void {
  const w = game.world;
  for (const s of w.settlements.values()) {
    const mine = new Set(s.tiles);
    expect(mine.size).toBe(s.tiles.length);
    let owned = 0;
    for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === s.id) owned++;
    expect(owned).toBe(s.tiles.length);
    const counts = new Array(s.buildings.length).fill(0);
    for (const i of s.tiles) {
      expect(w.owner[i]).toBe(s.id);
      expect(w.biome[i]).toBeGreaterThan(Biome.Lake);
      counts[w.structure[i]]++;
    }
    for (let k = 1; k < counts.length; k++) expect(s.buildings[k]).toBe(counts[k]);
    const sum = (m: Record<number, number>) => Object.values(m).reduce((a, b) => a + b, 0);
    expect(sum(s.cultures)).toBeCloseTo(1, 3);
    expect(sum(s.religions)).toBeCloseTo(1, 3);
    expect(Number.isInteger(s.pop)).toBe(true);
    const realm = w.realms.get(s.realmId)!;
    expect(realm.settlementIds).toContain(s.id);
  }
}

describe('founding', () => {
  it('rejects water, owned land and crowded sites; does the bookkeeping', () => {
    const game = setup();
    const realm = addRealm(game);
    const events: number[] = [];
    game.ctx.events.on('settlementFounded', (e) => events.push(e.settlementId));
    expect(found(game, 1, 1)).toBeNull(); // ocean
    const a = found(game, 30, 30)!;
    expect(a).not.toBeNull();
    expect(events).toEqual([a.id]);
    expect(realm.settlementIds).toEqual([a.id]);
    expect(realm.capitalId).toBe(a.id);
    expect(a.name).toBe('Place0');
    expect(a.buildings.length).toBe(Object.keys(Structure).length);
    expect(a.buildings[Structure.House]).toBeGreaterThan(0);
    expect(a.tiles.length).toBeGreaterThan(9);
    expect(found(game, 31, 30)).toBeNull(); // occupied/too close
    expect(found(game, 34, 34)).toBeNull(); // chebyshev 4
    const b = found(game, 35, 30)!;
    expect(b).not.toBeNull();
    expect(realm.capitalId).toBe(a.id);
    expect(realm.settlementIds).toEqual([a.id, b.id]);
    expect(b.name).not.toBe(a.name);
    expect(game.ctx.api.society.settlementAt(30, 30)).toBe(a);
    expect(game.ctx.api.society.nearestSettlement(34, 31, 6)).toBe(b);
    expect(game.ctx.api.society.nearestSettlement(50, 50, 6)).toBeNull();
    checkConsistent(game);
  });
});

describe('simulation', () => {
  it('a lone settlement grows, builds and expands its territory over 60 years', () => {
    const game = setup({ habitability: 0 });
    addRealm(game);
    const s = found(game, 30, 30, 100)!;
    const tiles0 = s.tiles.length;
    const builds0 = s.buildings.reduce((a, b) => a + b, 0);
    const tierEvents: number[] = [];
    game.ctx.events.on('settlementTierChanged', (e) => tierEvents.push(e.to));
    run(game, 60);
    expect(game.world.settlements.size).toBe(1);
    expect(s.pop).toBeGreaterThan(200);
    expect(s.tier).toBeGreaterThanOrEqual(1);
    expect(tierEvents.length).toBeGreaterThanOrEqual(1);
    expect(s.tiles.length).toBeGreaterThan(tiles0);
    expect(s.buildings.reduce((a, b) => a + b, 0)).toBeGreaterThan(builds0);
    expect(s.buildings[Structure.Palace]).toBe(1);
    expect(s.unrest).toBeLessThan(20);
    expect(s.taxIncome).toBeGreaterThan(0);
    checkConsistent(game);
  });

  it('settlers found new settlements for the same realm', () => {
    const game = setup();
    const realm = addRealm(game);
    found(game, 32, 32, 120);
    let spawned = false;
    game.ctx.events.on('settlementFounded', () => (spawned = true));
    run(game, 70);
    expect(spawned).toBe(true);
    expect(game.world.settlements.size).toBeGreaterThanOrEqual(3);
    for (const s of game.world.settlements.values()) expect(s.realmId).toBe(realm.id);
    expect(realm.settlementIds.length).toBe(game.world.settlements.size);
    const all = [...game.world.settlements.values()];
    for (const a of all) {
      for (const b of all) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThanOrEqual(5);
    }
    checkConsistent(game);
  });
});

describe('destruction', () => {
  it('damageArea razes structures and kills; applyPopLoss can wipe a settlement out', () => {
    const game = setup({ habitability: 0 });
    addRealm(game);
    const s = found(game, 30, 30, 200)!;
    const sid = s.id;
    const structuresBefore = s.buildings.reduce((a, b, k) => (k && k !== Structure.Ruin ? a + b : a), 0);
    game.ctx.api.society.damageArea(30, 30, 6, 1, 'meteor');
    expect(s.pop).toBeLessThan(200);
    expect(s.devastation).toBeGreaterThan(0);
    const after = s.buildings.reduce((a, b, k) => (k && k !== Structure.Ruin ? a + b : a), 0);
    expect(after).toBeLessThan(structuresBefore);
    checkConsistent(game);
    game.ctx.api.society.damageArea(31, 31, 0, 1, 'fire'); // single tile
    const destroyed: string[] = [];
    game.ctx.events.on('settlementDestroyed', (e) => destroyed.push(e.cause));
    const tiles = s.tiles.slice();
    const deaths = game.ctx.api.society.applyPopLoss(sid, 10000, 'war');
    expect(deaths).toBeGreaterThan(0);
    expect(destroyed).toEqual(['war']);
    expect(game.world.settlements.has(sid)).toBe(false);
    for (const i of tiles) expect(game.world.owner[i]).toBe(-1);
    expect(game.world.realms.get(100)!.settlementIds).not.toContain(sid);
  });

  it('destroySettlement leaves some ruins and a drowned centre is destroyed', () => {
    const game = setup({ habitability: 0 });
    addRealm(game);
    const s = found(game, 30, 30, 100)!;
    const tiles = s.tiles.slice();
    game.world.biome[30 * 64 + 30] = Biome.Ocean; // flood the centre
    run(game, 1);
    expect(game.world.settlements.has(s.id)).toBe(false);
    for (const i of tiles) expect(game.world.owner[i]).toBe(-1);
  });
});

describe('plague', () => {
  it('spreads over a trade link and burns out', () => {
    const game = setup({ habitability: 0 });
    addRealm(game);
    const a = found(game, 30, 30, 1200)!;
    const b = found(game, 38, 30, 1200)!;
    a.tradeLinks.push(b.id);
    b.tradeLinks.push(a.id);
    game.ctx.api.society.startPlague(a.id, 0.6);
    expect(a.plague).not.toBeNull();
    a.plague!.untilTick = game.world.tick + 4 * 360;
    let spread = false;
    for (let i = 0; i < 4 * 360 && !spread; i++) {
      game.step();
      if (b.plague) spread = true;
    }
    expect(spread).toBe(true);
    const popBefore = a.pop;
    run(game, 8);
    expect(a.plague).toBeNull();
    expect(b.plague).toBeNull();
    expect(a.pop).toBeLessThan(popBefore);
    expect(game.world.settlements.has(a.id) && game.world.settlements.has(b.id)).toBe(true);
    expect(a.ext.immuneUntil).toBeGreaterThan(game.world.tick);
  });
});

describe('great pestilence', () => {
  function crowd(n: number): { game: Game; all: Settlement[] } {
    const game = setup({ habitability: 0, size: 96 });
    addRealm(game);
    const all: Settlement[] = [];
    for (let k = 0; k < n; k++) all.push(found(game, 8 + (k % 10) * 8, 8 + Math.floor(k / 10) * 8, 100)!);
    return { game, all };
  }
  const infect = (game: Game, list: Settlement[], name: string): void => {
    for (const s of list) s.plague = { name, severity: 0.03, untilTick: game.world.tick + 3 * 360 };
  };
  const great = (game: Game) => game.world.chronicle.filter((e) => e.importance === 3 && e.text.includes('great pestilence'));

  it('needs a real simultaneous spread, then rests for a long cooldown', () => {
    const { game, all } = crowd(40);
    infect(game, all.slice(0, 7), 'Grey Fever'); // 17%: not a world event
    for (let i = 0; i < 40; i++) game.step();
    expect(great(game).length).toBe(0);
    infect(game, all.slice(0, 12), 'Grey Fever'); // 30% and more than 10
    for (let i = 0; i < 40; i++) game.step();
    expect(great(game).length).toBe(1);
    // a second wave soon after is not chronicled again
    infect(game, all.slice(12, 30), 'Red Pox');
    for (let i = 0; i < 60; i++) game.step();
    expect(great(game).length).toBe(1);
  });

  it('is not triggered by several unrelated local outbreaks', () => {
    const { game, all } = crowd(40);
    const names = ['Pale Cough', 'Black Rot', 'Red Pox', 'Silent Rot', 'Sweating Pox'];
    all.slice(0, 20).forEach((s, k) => infect(game, [s], names[k % 5]));
    for (let i = 0; i < 40; i++) game.step();
    expect(great(game).length).toBe(0); // 20 infected, but 5 different strains of 4 settlements each
  });

  it('ordinary outbreaks stay local', () => {
    const { game, all } = crowd(30);
    for (const s of all) s.pop = 1500;
    let maxInfected = 0;
    for (let y = 0; y < 30; y++) {
      for (let d = 0; d < 360; d++) {
        game.step();
        if (d % 30 === 0) maxInfected = Math.max(maxInfected, all.filter((s) => s.plague).length);
      }
    }
    expect(game.lastErrors).toEqual([]);
    expect(maxInfected).toBeLessThan(10);
    expect(great(game).length).toBe(0);
  });
});

describe('transfer & shares', () => {
  it('conquest raises unrest and shares stay normalised', () => {
    const game = setup({ habitability: 0 });
    addRealm(game);
    const s = found(game, 30, 30, 100)!;
    run(game, 3);
    const before = s.unrest;
    game.ctx.events.emit('settlementTransferred', { settlementId: s.id, fromRealmId: 100, toRealmId: 100, reason: 'conquest' });
    expect(s.unrest).toBeGreaterThan(before);
    run(game, 1);
    expect(s.unrest).toBeGreaterThan(5);
    checkConsistent(game);
  });
});

describe('misc', () => {
  it('build() places structures for other modules; tombs follow dead rulers', () => {
    const game = setup({ habitability: 0 });
    const realm = addRealm(game);
    const s = found(game, 30, 30, 100)!;
    const i = game.ctx.api.society.build(s.id, Structure.HolySite, 2);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(game.world.structure[i]).toBe(Structure.HolySite);
    expect(game.world.structureVariant[i]).toBe(2);
    expect(game.ctx.api.society.build(s.id, Structure.HolySite, 2)).toBe(i); // unique
    expect(game.ctx.api.society.build(9999, Structure.Tower, 0)).toBe(-1);
    game.world.characters.set(7, { id: 7, rulerOf: realm.id, realmId: realm.id, role: 'ruler' } as any);
    game.ctx.events.emit('characterDied', { characterId: 7, cause: 'old_age', killerId: null });
    expect(s.buildings[Structure.Tomb]).toBe(1);
    checkConsistent(game);
  });

  it('starving settlements send refugees to a healthier neighbour', () => {
    const game = setup({ habitability: 0 });
    addRealm(game);
    const a = found(game, 30, 30, 300)!;
    const b = found(game, 40, 30, 150)!;
    a.devastation = 90;
    a.ext.nextSettle = 1e9;
    b.ext.nextSettle = 1e9;
    const popB = b.pop;
    let sawRefugee = false;
    for (let i = 0; i < 2 * 360; i++) {
      game.step();
      for (const u of game.world.units.values()) if (u.kind === 'refugee') sawRefugee = true;
    }
    expect(game.lastErrors).toEqual([]);
    expect(sawRefugee).toBe(true);
    expect(b.pop).toBeGreaterThan(popB);
    checkConsistent(game);
  });
});

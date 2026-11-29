import { describe, expect, it } from 'vitest';
import type { PowerUse } from '../core/api';
import { Biome, ERA_NAMES, MAX_ERA, MAX_HEIGHT, SEA_LEVEL } from '../core/constants';
import type { Game } from '../core/game';
import { makeTestGame } from '../core/testing';
import type { Character, Realm, Religion, Settlement } from '../core/types';
import { monthlyRegen, powerCap } from './economy';
import { MAX_SLOPE } from './shared';
import { install } from './index';

type Calls = Record<string, any[][]>;

function mkSettlement(id: number, x: number, y: number, realmId: number, pop = 500): Settlement {
  return {
    id, name: `Town${id}`, x, y, foundedTick: 0, realmId, pop, tier: 2, cultures: { 1: 1 }, religions: { 1: 1 },
    food: 100, wealth: 0, taxIncome: 0, manpower: 10, manpowerMax: 40, prosperity: 50, unrest: 0, devastation: 0,
    development: 10, fortLevel: 0, garrison: 0, tiles: [], buildings: [], occupiedBy: null, siegedBy: null,
    plague: null, tradeLinks: [], isHolySiteOf: [], mods: [], ext: {},
  };
}

function mkRealm(id: number, ruler: number, sids: number[]): Realm {
  return {
    id, name: `Realm${id}`, color: 0, foundedTick: 0, destroyedTick: null, rulerId: ruler, capitalId: sids[0],
    settlementIds: sids, liegeId: null, vassalIds: [], rank: 3, government: 'feudal', succession: 'primogeniture',
    genderLaw: 'equal', centralization: 1, tolerance: 1, cultureId: 1, religionId: 1, treasury: 0, income: 0,
    stability: 50, legitimacy: 50, prestige: 0, relations: {}, claims: [], warIds: [], factions: [], council: {},
    landless: false, mods: [], ext: {},
  };
}

function mkChar(id: number, realmId: number): Character {
  return {
    id, name: `Char${id}`, epithet: '', sex: 'm', birthTick: 0, deathTick: null, deathCause: null, dynastyId: null,
    fatherId: null, motherId: null, spouseIds: [], childIds: [], cultureId: 1, religionId: 1, traits: [],
    skills: { diplomacy: 5, martial: 5, stewardship: 5, intrigue: 5, learning: 5, prowess: 5 }, health: 8,
    fertility: 0.5, piety: 0, prestige: 0, stress: 0, realmId, rulerOf: realmId, role: 'ruler', armyId: null,
    relations: {}, claims: [], scheme: null, mods: [], bio: [], portraitSeed: 1, favorite: false, ext: {},
  } as Character;
}

function mkReligion(id: number): Religion {
  return {
    id, name: `Faith${id}`, adherent: 'Fx', color: 0, parentId: null, foundedTick: 0, extinctTick: null, founderId: null,
    originX: 0, originY: 0, kind: 'animism', deities: [], tenets: [],
    doctrines: { clergy: 'none', headOfFaith: 'none', proselytism: 1, pluralism: 1, holyWar: false, marriage: 'monogamy', gender: 'any_clergy', afterlife: 'ancestors', sacrifice: 'none' },
    organized: false, holySites: [], headId: null, fervor: 50, divineFavor: 0, followers: 300, symbolSeed: 1, ext: {},
  };
}

/** A small populated world with recording fakes for every API we call. */
function setup(): { game: Game; calls: Calls; use: (id: string, over?: Partial<PowerUse>) => ReturnType<Game['ctx']['api']['powers']['use']> } {
  const game = makeTestGame([install], { width: 64, height: 64 });
  const { world, ctx } = game;
  world.divine.sandbox = true;
  world.cultures.set(1, { id: 1, name: 'Avar', era: 0, extinctTick: null } as any);
  world.religions.set(1, mkReligion(1));
  world.religions.set(2, mkReligion(2));
  // two realms with two settlements each
  const s1 = mkSettlement(1, 20, 20, 1);
  const s2 = mkSettlement(2, 24, 20, 1);
  const s3 = mkSettlement(3, 40, 40, 2);
  const s4 = mkSettlement(4, 44, 40, 2);
  for (const s of [s1, s2, s3, s4]) world.settlements.set(s.id, s);
  world.realms.set(1, mkRealm(1, 10, [1, 2]));
  world.realms.set(2, mkRealm(2, 11, [3, 4]));
  world.characters.set(10, mkChar(10, 1));
  world.characters.set(11, mkChar(11, 2));
  world.armies.set(50, { id: 50, realmId: 1, x: 30, y: 30, px: 30, py: 30, path: [], pathIndex: 0, facing: 0, soldiers: 100 } as any);
  world.nextId = 1000;

  const calls: Calls = {};
  const rec = (name: string, ret?: (...a: any[]) => any) => (...args: any[]) => {
    (calls[name] ??= []).push(args);
    return ret ? ret(...args) : undefined;
  };
  const at = (x: number, y: number) => [...world.settlements.values()].find((s) => Math.hypot(s.x - x, s.y - y) <= 3) ?? null;
  const api = ctx.api as any;
  api.worldgen = { reclassify: rec('reclassify'), habitability: () => 1 };
  api.society = {
    settlementAt: at,
    nearestSettlement: (x: number, y: number) => at(x, y) ?? world.settlements.get(1),
    foundSettlement: rec('foundSettlement', (o: any) => mkSettlement(99, o.x, o.y, o.realmId)),
    applyPopLoss: rec('applyPopLoss', () => 3),
    damageArea: rec('damageArea'),
    startPlague: rec('startPlague'),
    build: rec('build', () => 5),
  };
  api.religion = {
    addDivineFavor: rec('addDivineFavor'),
    convertSettlement: rec('convertSettlement'),
    schism: rec('schism', () => mkReligion(77)),
  };
  api.characters = {
    kill: rec('kill'),
    addTrait: rec('addTrait'),
    addModifier: rec('addModifier'),
    addBio: rec('addBio'),
    fullName: (id: number) => `Lord ${id}`,
  };
  api.politics = {
    createRealm: rec('createRealm', () => mkRealm(88, 12, [])),
    transferSettlement: rec('transferSettlement'),
    triggerRevolt: rec('triggerRevolt', () => mkRealm(89, 13, [])),
    addOpinion: rec('politicsOpinion'),
    fullName: (id: number) => `Kingdom of ${id}`,
  };
  api.culture = {
    advanceToEra: rec('advanceToEra', (id: number, era: number) => {
      const c = world.cultures.get(id);
      if (c && era > c.era) c.era = era;
    }),
    eraName: (e: number) => ERA_NAMES[e],
  };
  api.military = {
    declareWar: rec('declareWar', () => ({ id: 500 })),
    endWar: rec('endWar'),
    damageArmy: rec('damageArmy'),
    warsOf: () => [{ id: 500 }, { id: 501 }],
    areAtWar: () => false,
  };
  (ctx as any).spawnTribe = rec('spawnTribe', (x: number, y: number) => mkSettlement(98, x, y, 3));
  const use = (id: string, over: Partial<PowerUse> = {}) =>
    ctx.api.powers.use(id, { x: 20, y: 20, radius: 3, first: true, ...over });
  return { game, calls, use };
}

const ids = (g: Game) => g.ctx.api.powers.list().map((p) => p.id);

describe('power list', () => {
  it('has unique ids, non-empty categories and sane radii', () => {
    const { game } = setup();
    const list = game.ctx.api.powers.list();
    expect(list.length).toBeGreaterThanOrEqual(30);
    expect(new Set(ids(game)).size).toBe(list.length);
    for (const cat of ['terrain', 'nature', 'life', 'bless', 'wrath', 'fate']) {
      expect(list.some((p) => p.category === cat)).toBe(true);
    }
    for (const p of list) {
      expect(p.minRadius).toBeGreaterThanOrEqual(1);
      expect(p.radius).toBeGreaterThanOrEqual(p.minRadius);
      expect(p.maxRadius).toBeGreaterThanOrEqual(p.radius);
      expect(p.cost).toBeGreaterThan(0);
      expect(p.icon.length).toBeGreaterThan(0);
      expect(game.ctx.api.powers.get(p.id)).toBe(p);
    }
  });
});

describe('economy', () => {
  it('rejects unaffordable uses without side effects; sandbox is free', () => {
    const { game, calls, use } = setup();
    const w = game.world;
    w.divine.sandbox = false;
    w.divine.power = 1;
    const h = w.height.slice();
    const r = use('meteor');
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/power/i);
    expect(w.height).toEqual(h);
    expect(w.divine.power).toBe(1);
    expect(calls.damageArea).toBeUndefined();
    expect(game.ctx.api.powers.canAfford('meteor')).toBe(false);
    w.divine.sandbox = true;
    expect(game.ctx.api.powers.canAfford('meteor')).toBe(true);
    expect(use('meteor').ok).toBe(true);
    expect(w.divine.power).toBe(1);
  });

  it('deducts the cost and counts wraths/miracles', () => {
    const { game, use } = setup();
    const w = game.world;
    w.divine.sandbox = false;
    w.divine.power = 500;
    expect(use('bless_settlement').ok).toBe(true);
    expect(w.divine.power).toBe(475);
    expect(w.divine.miracles).toBe(1);
    expect(use('plague').ok).toBe(true);
    expect(w.divine.wraths).toBe(1);
  });

  it('regenerates monthly up to maxPower', () => {
    const { game } = setup();
    const w = game.world;
    w.divine.sandbox = false;
    w.divine.power = 10;
    const sys = game.systems.find((s) => s.id === 'powers')!;
    sys.monthly!(w);
    expect(w.divine.power).toBeGreaterThan(10);
    w.divine.power = w.divine.maxPower - 0.1;
    sys.monthly!(w);
    expect(w.divine.power).toBe(w.divine.maxPower);
  });

  it('scales sensibly', () => {
    const { game } = setup();
    const w = game.world;
    const early = monthlyRegen(w);
    expect(early).toBeGreaterThan(3);
    expect(early).toBeLessThan(8);
    w.religions.get(1)!.followers = 500000;
    w.religions.get(1)!.fervor = 80;
    const late = monthlyRegen(w);
    expect(late).toBeGreaterThan(35);
    expect(late).toBeLessThan(80);
    expect(powerCap(w)).toBeGreaterThanOrEqual(200);
    for (const s of w.settlements.values()) s.pop = 500000;
    expect(powerCap(w)).toBeGreaterThan(1800);
  });
});

describe('terrain', () => {
  it('raise and lower change heights within bounds, call reclassify and mark dirty', () => {
    const { game, calls, use } = setup();
    const w = game.world;
    const i = 20 * w.width + 20;
    const before = w.height[i];
    w.dirtyChunks.clear();
    expect(use('raise_land').ok).toBe(true);
    expect(w.height[i]).toBeGreaterThan(before);
    expect(calls.reclassify.length).toBeGreaterThan(0);
    expect(w.dirtyChunks.size).toBeGreaterThan(0);
    for (let k = 0; k < 80; k++) use('lower_land', { first: false });
    expect(w.height[i]).toBeGreaterThanOrEqual(0);
    expect(w.height[i]).toBeLessThan(before);
  });

  it('respects the max-slope rule after a long stroke', () => {
    const { game, use } = setup();
    const w = game.world;
    use('raise_mountain', { x: 30, y: 30 });
    for (let k = 0; k < 150; k++) use('raise_mountain', { x: 30, y: 30, first: false });
    expect(w.height[30 * w.width + 30]).toBe(MAX_HEIGHT);
    for (let y = 12; y < 48; y++) {
      for (let x = 12; x < 48; x++) {
        const h = w.height[y * w.width + x];
        if (x + 1 < w.width) expect(Math.abs(h - w.height[y * w.width + x + 1])).toBeLessThanOrEqual(MAX_SLOPE);
        if (y + 1 < w.height_) expect(Math.abs(h - w.height[(y + 1) * w.width + x])).toBeLessThanOrEqual(MAX_SLOPE);
      }
    }
  });

  it('dig_sea pushes land below sea level; flatten and smooth work', () => {
    const { game, use } = setup();
    const w = game.world;
    use('dig_sea', { x: 30, y: 30 });
    expect(w.height[30 * w.width + 30]).toBeLessThan(SEA_LEVEL);
    use('raise_mountain', { x: 12, y: 12 });
    const peak = w.height[12 * w.width + 12];
    for (let k = 0; k < 10; k++) use('smooth', { x: 12, y: 12, first: false });
    expect(w.height[12 * w.width + 12]).toBeLessThan(peak);
    use('flatten', { x: 12, y: 12 });
    expect(use('flatten', { x: 12, y: 12, first: false }).ok).toBe(true);
  });
});

describe('nature', () => {
  it('rain extinguishes fire and raises moisture; scorch makes wasteland; spring draws a river', () => {
    const { game, use } = setup();
    const w = game.world;
    const i = 20 * w.width + 20;
    w.fire[i] = 100;
    const m = w.moisture[i];
    use('rain');
    expect(w.fire[i]).toBe(0);
    expect(w.moisture[i]).toBeGreaterThan(m);
    use('scorch', { radius: 6 });
    expect(w.biome[i]).toBe(Biome.Wasteland);
    expect(use('spring', { x: 10, y: 10 }).ok).toBe(true);
    expect(w.river[10 * w.width + 10]).toBeGreaterThan(0);
  });

  it('spawn_wildlife makes herd units owned by nature', () => {
    const { game, use } = setup();
    expect(use('spawn_wildlife').ok).toBe(true);
    const herds = [...game.world.units.values()];
    expect(herds.length).toBeGreaterThan(0);
    expect(herds.every((u) => u.kind === 'herd' && u.ownerModule === 'nature')).toBe(true);
  });
});

describe('wrath', () => {
  it('meteor craters the centre and damages the area', () => {
    const { game, calls, use } = setup();
    const w = game.world;
    const i = 30 * w.width + 30;
    const before = w.height[i];
    expect(use('meteor', { x: 30, y: 30, radius: 4 }).ok).toBe(true);
    expect(w.height[i]).toBeLessThan(before);
    expect(calls.damageArea.length).toBeGreaterThan(0);
    expect(calls.damageArmy?.length ?? 0).toBeGreaterThan(0);
    expect(w.chronicle.length).toBe(1);
  });

  it('nuke levels what is under it, poisons the land and leaves fallout', () => {
    const { game, calls, use } = setup();
    const w = game.world;
    const i = 20 * w.width + 20;
    const before = w.height[i];
    const effects: string[] = [];
    game.ctx.events.on('effect', (e) => effects.push(e.kind));
    expect(use('nuke', { x: 20, y: 20, radius: 6 }).ok).toBe(true);
    expect(effects).toContain('nuke');
    expect(w.height[i]).toBeLessThan(before);
    expect(w.biome[i]).toBe(Biome.Wasteland);
    expect(calls.damageArea.some((c) => c[3] === 1 && c[4] === 'nuke')).toBe(true);
    // the town at ground zero loses most of its people, the one four tiles away fewer
    const loss = (id: number) => calls.applyPopLoss.find((c) => c[0] === id)?.[1] ?? 0;
    expect(loss(1)).toBeGreaterThanOrEqual(450);
    expect(loss(2)).toBeGreaterThan(0);
    expect(loss(2)).toBeLessThan(loss(1));
    expect(loss(3)).toBe(0);
    expect(w.settlements.get(2)!.mods.some((m) => m.id === 'fallout')).toBe(true);
    expect(w.settlements.get(3)!.mods.length).toBe(0);
    expect(w.chronicle.at(-1)!.importance).toBe(3);
    expect(w.chronicle.at(-1)!.text).toContain('Town1');
    expect(use('nuke', { x: -5, y: 3 }).ok).toBe(false);
  });

  it('smite kills the ruler with cause divine', () => {
    const { calls, use } = setup();
    expect(use('smite').ok).toBe(true);
    expect(calls.kill[0]).toEqual([10, 'divine']);
    expect(use('smite', { ref: { type: 'character', id: 11 } }).ok).toBe(true);
    expect(calls.kill[1][0]).toBe(11);
  });
});

describe('bless & fate', () => {
  it('bless_settlement adds a live modifier and positive favour', () => {
    const { game, calls, use } = setup();
    expect(use('bless_settlement').ok).toBe(true);
    const s = game.world.settlements.get(1)!;
    expect(s.mods.some((m) => m.id === 'divine_blessing' && m.untilTick > game.world.tick)).toBe(true);
    expect(calls.addDivineFavor[0][1]).toBeGreaterThan(0);
  });

  it('incite_war declares a divine war on the nearest rival', () => {
    const { calls, use } = setup();
    expect(use('incite_war').ok).toBe(true);
    const [a, b, cb] = calls.declareWar[0];
    expect([a, b]).toEqual([1, 2]);
    expect(cb.kind).toBe('divine');
    expect(cb.targetSettlementIds.length).toBeGreaterThan(0);
    expect(cb.claimantId).toBeNull();
  });

  it('crown_champion transfers a settlement to a new realm', () => {
    const { calls, use } = setup();
    expect(use('crown_champion').ok).toBe(true);
    expect(calls.transferSettlement[0]).toEqual([1, 88, 'divine']);
  });
});

describe('divine inspiration of an age', () => {
  const POWER = 'dawn_of_ages';

  it('appears in the toolbar list among the blessings', () => {
    const { game } = setup();
    const def = game.ctx.api.powers.get(POWER)!;
    expect(def).toMatchObject({ name: 'Divine Inspiration', category: 'bless', target: 'entity' });
    expect(game.ctx.api.powers.list().filter((p) => p.name === def.name)).toHaveLength(1);
  });

  it("advances the settlement's dominant culture by exactly one era, dearer each time", () => {
    const { game, calls, use } = setup();
    const w = game.world;
    w.divine.sandbox = false;
    w.divine.power = 1000;
    w.cultures.set(2, { id: 2, name: 'Other', era: 6, extinctTick: null } as any);
    w.settlements.get(1)!.cultures = { 1: 0.7, 2: 0.3 };
    const res = use(POWER);
    expect(res.ok).toBe(true);
    expect(res.message).toContain(ERA_NAMES[1]);
    expect(calls.advanceToEra).toEqual([[1, 1]]);
    expect(w.cultures.get(1)!.era).toBe(1);
    expect(w.cultures.get(2)!.era).toBe(6);
    expect(w.divine.power).toBe(1000 - 150);
    expect(w.divine.miracles).toBe(1);
    expect(use(POWER).ok).toBe(true);
    expect(w.divine.power).toBe(1000 - 150 - 175);
  });

  it('costs nothing and changes nothing when it cannot work', () => {
    const { game, calls, use } = setup();
    const w = game.world;
    w.divine.sandbox = false;
    w.divine.power = 200;
    w.cultures.get(1)!.era = 5; // 150 + 5 x 25 = 275 needed
    expect(use(POWER).ok).toBe(false);
    w.divine.power = 1000;
    w.cultures.get(1)!.era = MAX_ERA;
    expect(use(POWER).ok).toBe(false);
    expect(use(POWER, { x: 55, y: 5, ref: { type: 'settlement', id: 4242 } }).ok).toBe(false);
    expect(w.divine.power).toBe(1000);
    expect(calls.advanceToEra).toBeUndefined();
  });
});

describe('life', () => {
  it('spawn_tribe calls ctx.spawnTribe and chronicles; refuses water', () => {
    const { game, calls, use } = setup();
    expect(use('spawn_tribe', { x: 10, y: 30 }).ok).toBe(true);
    expect(calls.spawnTribe[0]).toEqual([10, 30]);
    expect(game.world.chronicle.some((e) => e.text.includes('breathe life'))).toBe(true);
    const r = use('spawn_tribe', { x: 1, y: 1 });
    expect(r.ok).toBe(false);
    expect(calls.spawnTribe.length).toBe(1);
  });

  it('seed_colony founds a settlement of the nearest culture', () => {
    const { calls, use } = setup();
    expect(use('seed_colony', { x: 28, y: 28 }).ok).toBe(true);
    expect(calls.foundSettlement[0][0]).toMatchObject({ realmId: 1, cultureId: 1, religionId: 1 });
  });
});

describe('every power', () => {
  it('can be invoked on a populated world without throwing, in sandbox and at every spot', () => {
    for (const where of [{ x: 20, y: 20 }, { x: 30, y: 30 }, { x: 1, y: 1 }, { x: 62, y: 62 }]) {
      const { game, use } = setup();
      for (const id of ids(game)) {
        expect(() => use(id, where)).not.toThrow();
        expect(() => use(id, { ...where, first: false })).not.toThrow();
        expect(() => use(id, { ...where, ref: { type: 'settlement', id: 3 } })).not.toThrow();
        expect(() => use(id, { ...where, ref: { type: 'realm', id: 1 }, ref2: { type: 'realm', id: 2 } })).not.toThrow();
        expect(() => use(id, { ...where, ref: { type: 'character', id: 99999 } })).not.toThrow();
      }
    }
  });

  it('survives stub APIs returning undefined', () => {
    const game = makeTestGame([install]);
    const { world } = game;
    world.divine.sandbox = true;
    world.settlements.set(1, mkSettlement(1, 20, 20, 1));
    world.realms.set(1, mkRealm(1, 10, [1]));
    world.characters.set(10, mkChar(10, 1));
    world.religions.set(1, mkReligion(1));
    (game.ctx as any).spawnTribe = () => null; // core spawnTribe needs real culture/religion modules
    for (const id of ids(game)) {
      try { game.ctx.api.powers.use(id, { x: 20, y: 20, radius: 3, first: true }); } catch (e) { throw new Error(id + ': ' + (e as Error).stack); }
    }
  });
});

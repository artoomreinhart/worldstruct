import { describe, expect, it } from 'vitest';
import { MOD_KEYS } from '../core/api';
import type { Game } from '../core/game';
import { makeTestGame } from '../core/testing';
import type { Character, Culture, Realm, Religion, Settlement } from '../core/types';
import { dominant } from '../core/util';
import { TENETS } from './data';
import { install } from './index';

const SYL = ['za', 'ka', 're', 'sh', 'vel', 'mar', 'ith', 'en', 'or', 'uun', 'sal', 'eth', 'mi', 'ro', 'vi', 'khu', 'ra', 'dun', 'ao', 'tel'];

function setup(opts: { width?: number; height?: number } = {}): Game {
  const game = makeTestGame([install], opts);
  const { ctx, world } = game;
  const word = () => {
    const n = ctx.rng.int(2, 3);
    let s = '';
    for (let i = 0; i < n; i++) s += ctx.rng.pick(SYL);
    return s[0].toUpperCase() + s.slice(1);
  };
  (ctx.api as any).culture = {
    name: (_id: number, _kind: string) => word(),
    personName: () => word(),
  };
  (ctx.api as any).characters = {
    createCharacter: (o: any): Character => {
      const c = makeChar(world.nextId++, o);
      c.name = word();
      world.characters.set(c.id, c);
      return c;
    },
    addBio: (id: number, text: string) => world.characters.get(id)?.bio.push({ tick: world.tick, text }),
    personality: () => undefined,
  };
  (ctx.api as any).society = { build: () => 1 };
  return game;
}

function makeChar(id: number, o: any): Character {
  return {
    id, name: 'X', epithet: '', sex: o.sex ?? 'm', birthTick: 0, deathTick: null, deathCause: null, dynastyId: null,
    fatherId: null, motherId: null, spouseIds: [], childIds: [], cultureId: o.cultureId, religionId: o.religionId,
    traits: [], skills: { diplomacy: 5, martial: 5, stewardship: 5, intrigue: 5, learning: 5, prowess: 5 }, health: 8,
    fertility: 0.5, piety: 10, prestige: 0, stress: 0, realmId: o.realmId ?? null, rulerOf: null, role: o.role ?? 'courtier',
    armyId: null, relations: {}, claims: [], scheme: null, mods: [], bio: [], portraitSeed: 1, favorite: false, ext: {},
  } as Character;
}

function addCulture(game: Game, id: number, over: Partial<Culture> = {}): Culture {
  const c = {
    id, name: `Culture${id}`, color: 0xffffff, parentId: null, heritageId: id, foundedTick: 0, extinctTick: null,
    originX: 20, originY: 20, ethos: 'spiritual', era: 1, archStyle: 'timber', genderLaw: 'equal', skinTone: 0.5, hairTone: 1,
    population: 100, ext: {}, innovations: [], traditions: [],
    values: { militarism: 0, piety: 0.2, tradition: 0.2, collectivism: 0.2, hierarchy: 0, xenophobia: 0, mercantilism: 0 },
    ...over,
  } as Culture;
  game.world.cultures.set(id, c);
  return c;
}

function addRealm(game: Game, id: number, religionId: number, over: Partial<Realm> = {}): Realm {
  const r = {
    id, name: `Realm${id}`, color: 0, foundedTick: 0, destroyedTick: null, rulerId: null, capitalId: -1, settlementIds: [],
    liegeId: null, vassalIds: [], rank: 1, government: 'tribal', succession: 'strongest', genderLaw: 'equal', centralization: 1,
    tolerance: 1, cultureId: 1, religionId, treasury: 0, income: 0, stability: 50, legitimacy: 50, prestige: 0, relations: {},
    claims: [], warIds: [], factions: [], council: {}, landless: false, mods: [], ext: {}, ...over,
  } as Realm;
  game.world.realms.set(id, r);
  return r;
}

function addSettlement(game: Game, id: number, x: number, y: number, realmId: number, pop: number, religions: Record<number, number>, over: Partial<Settlement> = {}): Settlement {
  const s = {
    id, name: `Town${id}`, x, y, foundedTick: 0, realmId, pop, tier: pop >= 800 ? 2 : pop >= 150 ? 1 : 0,
    cultures: { 1: 1 }, religions, food: 0, wealth: 0, taxIncome: 0, manpower: 0, manpowerMax: 0, prosperity: 40, unrest: 0,
    devastation: 0, development: 0, fortLevel: 0, garrison: 0, tiles: [], buildings: new Array(21).fill(0), occupiedBy: null,
    siegedBy: null, plague: null, tradeLinks: [], isHolySiteOf: [], mods: [], ext: {}, ...over,
  } as Settlement;
  game.world.settlements.set(id, s);
  const realm = game.world.realms.get(realmId);
  if (realm) {
    realm.settlementIds.push(id);
    if (realm.capitalId < 0) realm.capitalId = id;
  }
  return s;
}

function describeFaith(game: Game, r: Religion): string {
  const api = game.ctx.api.religion;
  const gods = r.deities.map((d) => `${d.name} (${d.domain}, ${d.sex}) ${d.epithet}`).join('; ') || '(no gods)';
  const d = r.doctrines;
  return [
    `${r.name}  [${r.adherent}]  kind=${r.kind} organized=${r.organized}`,
    `  gods: ${gods}`,
    `  tenets: ${r.tenets.map((t) => api.tenetInfo(t).name).join(', ')}`,
    `  doctrines: clergy=${d.clergy} head=${d.headOfFaith} prosel=${d.proselytism} plural=${d.pluralism} holyWar=${d.holyWar} marriage=${d.marriage} gender=${d.gender} afterlife=${d.afterlife} sacrifice=${d.sacrifice}`,
  ].join('\n');
}

function stepDays(game: Game, days: number): void {
  for (let i = 0; i < days; i++) game.step();
}

describe('faith generation', () => {
  it('generates coherent root faiths', () => {
    const game = setup();
    addCulture(game, 1);
    addCulture(game, 2, { ethos: 'warlike', era: 3, values: { militarism: 0.8, piety: 0.5, tradition: 0, collectivism: -0.3, hierarchy: 0.6, xenophobia: 0.7, mercantilism: -0.2 } });
    const api = game.ctx.api.religion;
    const names = new Set<string>();
    const kinds = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const r = api.createReligion({ cultureId: 1 + (i % 2), originX: 10 + (i % 20), originY: 10 + ((i * 3) % 20) });
      expect(game.world.religions.get(r.id)).toBe(r);
      expect(r.name.length).toBeGreaterThan(3);
      expect(r.adherent.length).toBeGreaterThan(1);
      expect(new Set(r.tenets).size).toBe(r.tenets.length);
      expect(r.tenets.length).toBeGreaterThanOrEqual(2);
      expect(r.tenets.length).toBeLessThanOrEqual(6);
      for (const t of r.tenets) expect(TENETS.some((x) => x.id === t)).toBe(true);
      kinds.add(r.kind);
      names.add(r.name);
      if (r.kind === 'monotheism') expect(r.deities.length).toBe(1);
      if (r.kind === 'animism') expect(r.deities.length).toBeLessThanOrEqual(2);
      if (r.kind === 'polytheism') {
        expect(r.deities.length).toBeGreaterThanOrEqual(3);
        expect(r.deities.length).toBeLessThanOrEqual(8);
      }
      if (r.kind === 'henotheism') expect(r.deities.length).toBeGreaterThanOrEqual(3);
      if (r.kind === 'dualism') expect(r.deities.length).toBe(2);
      for (const d of r.deities) {
        expect(d.name.length).toBeGreaterThan(0);
        expect(d.epithet.length).toBeGreaterThan(0);
      }
      expect(new Set(r.deities.map((d) => d.name)).size).toBe(r.deities.length);
      expect(r.fervor).toBe(50);
      expect(r.divineFavor).toBe(0);
      expect(r.parentId).toBeNull();
    }
    expect(names.size).toBeGreaterThan(60); // names are distinct
    expect(kinds.size).toBeGreaterThanOrEqual(4);
  });

  it('prints three sample faiths', () => {
    const game = setup();
    addCulture(game, 1);
    addCulture(game, 2, { ethos: 'warlike', era: 2, values: { militarism: 0.7, piety: 0.5, tradition: 0, collectivism: 0, hierarchy: 0.5, xenophobia: 0.5, mercantilism: 0 } });
    const api = game.ctx.api.religion;
    const out: string[] = [];
    const a = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'polytheism' });
    const b = api.createReligion({ cultureId: 2, originX: 30, originY: 20, kind: 'henotheism' });
    const c = api.createReligion({ cultureId: 1, originX: 10, originY: 30, kind: 'animism' });
    const child = api.createReligion({ cultureId: 1, originX: 20, originY: 20, parentId: a.id });
    for (const r of [a, b, c, child]) out.push(describeFaith(game, r));
    out.push(`  child changes: ${(child.ext.lineage.changes as string[]).join(' | ')}`);
    console.log('\n' + out.join('\n'));
    expect(out.length).toBe(5);
  });

  it('modifier is finite, bounded and fast for every key', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    for (let i = 0; i < 40; i++) {
      const r = api.createReligion({ cultureId: 1, originX: 20, originY: 20 });
      for (const k of MOD_KEYS) {
        const v = api.modifier(r.id, k);
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThanOrEqual(0.5);
      }
    }
    expect(api.modifier(99999, 'popGrowth')).toBe(0);
    expect(api.tenetInfo('nope').name).toBeTruthy();
    expect(api.kindInfo('nope').name).toBeTruthy();
    expect(api.tenetInfo('warrior_cult').name).toBe('Warrior Cult');
  });

  it('child faiths mutate their parents meaningfully', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    let different = 0;
    for (let i = 0; i < 30; i++) {
      const p = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'polytheism' });
      const c = api.createReligion({ cultureId: 1, originX: 22, originY: 22, parentId: p.id });
      expect(c.parentId).toBe(p.id);
      expect(c.ext.lineage.parentId).toBe(p.id);
      expect(c.fervor).toBeGreaterThanOrEqual(65);
      const tenetDiff = c.tenets.some((t) => !p.tenets.includes(t)) || p.tenets.some((t) => !c.tenets.includes(t));
      const docDiff = JSON.stringify(c.doctrines) !== JSON.stringify(p.doctrines);
      if (tenetDiff || docDiff || c.kind !== p.kind) different++;
      expect(c.name).not.toBe(p.name);
      if (c.kind === 'monotheism') expect(c.deities.length).toBe(1);
      // parent untouched
      expect(p.deities.length).toBeGreaterThanOrEqual(3);
    }
    expect(different).toBe(30);
  });
});

describe('hostility', () => {
  it('is 0 for self, high for fundamentalist heresies, lower for pluralists', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const mk = (pluralism: number): [Religion, Religion] => {
      const p = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'polytheism' });
      p.doctrines.pluralism = pluralism;
      p.tenets = p.tenets.filter((t) => t !== 'syncretism' && t !== 'tolerance_of_strangers');
      const c = api.createReligion({ cultureId: 1, originX: 22, originY: 22, parentId: p.id });
      c.doctrines.pluralism = pluralism;
      c.tenets = c.tenets.filter((t) => t !== 'syncretism' && t !== 'tolerance_of_strangers');
      game.ctx.events.emit('religionCreated', { religionId: c.id, parentId: p.id }); // invalidates caches
      return [p, c];
    };
    const [fp, fc] = mk(0);
    const [pp, pc] = mk(2);
    expect(api.hostility(fp.id, fp.id)).toBe(0);
    const fund = api.hostility(fp.id, fc.id);
    const plur = api.hostility(pp.id, pc.id);
    expect(fund).toBeGreaterThanOrEqual(0.75);
    expect(fund).toBeLessThanOrEqual(1);
    expect(plur).toBeGreaterThanOrEqual(0.3);
    expect(plur).toBeLessThan(fund - 0.3);
    expect(api.hostility(fc.id, fp.id)).toBeGreaterThanOrEqual(0.75); // symmetric for equals
    expect(api.hostility(1e6, fp.id)).toBeGreaterThanOrEqual(0); // dangling id is harmless
  });

  it('human sacrifice raises hostility; holy war needs doctrine, organisation and hostility', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'monotheism' });
    const b = api.createReligion({ cultureId: 1, originX: 25, originY: 25, kind: 'animism' });
    a.doctrines.pluralism = 0;
    a.doctrines.sacrifice = 'none';
    b.doctrines.sacrifice = 'offerings';
    a.tenets = ['proselytizers', 'divine_law'];
    b.tenets = ['ancestor_veneration', 'sacred_groves'];
    a.doctrines.holyWar = true;
    a.organized = true;
    game.ctx.events.emit('religionCreated', { religionId: a.id, parentId: null });
    const base = api.hostility(a.id, b.id);
    expect(base).toBeGreaterThan(0.55);
    expect(api.canHolyWar(a.id, b.id)).toBe(true);
    expect(api.canHolyWar(b.id, a.id)).toBe(false);
    a.doctrines.holyWar = false;
    game.ctx.events.emit('religionCreated', { religionId: a.id, parentId: null });
    expect(api.canHolyWar(a.id, b.id)).toBe(false);
    b.doctrines.sacrifice = 'human';
    a.doctrines.pluralism = 2;
    game.ctx.events.emit('religionCreated', { religionId: a.id, parentId: null });
    const hs = api.hostility(a.id, b.id);
    b.doctrines.sacrifice = 'offerings';
    game.ctx.events.emit('religionCreated', { religionId: a.id, parentId: null });
    expect(hs).toBeGreaterThan(api.hostility(a.id, b.id));
  });
});

describe('conversion', () => {
  it('keeps shares normalised and fires the flip event exactly once', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 20, originY: 20 });
    const b = api.createReligion({ cultureId: 1, originX: 25, originY: 25 });
    addRealm(game, 1, a.id);
    const s = addSettlement(game, 10, 20, 20, 1, 500, { [a.id]: 1 });
    let flips = 0;
    let effects = 0;
    game.ctx.events.on('settlementReligionChanged', (e) => {
      flips++;
      expect(e.fromId).toBe(a.id);
      expect(e.toId).toBe(b.id);
    });
    game.ctx.events.on('effect', (e) => e.kind === 'conversion' && effects++);
    for (let i = 0; i < 6; i++) {
      api.convertSettlement(s.id, b.id, 0.1);
      const sum = Object.values(s.religions).reduce((x, y) => x + y, 0);
      expect(sum).toBeGreaterThan(0.999);
      expect(sum).toBeLessThan(1.001);
    }
    expect(flips).toBe(1);
    expect(effects).toBe(1);
    expect(dominant(s.religions)).toBe(b.id);
    expect(game.world.chronicle.filter((c) => c.text.includes('turns from')).length).toBe(1);
    api.convertSettlement(999, b.id, 0.5); // dangling
    api.convertSettlement(s.id, 999, 0.5);
  });

  it('two near-equal faiths do not trade the recorded majority back and forth', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'polytheism' });
    const b = api.createReligion({ cultureId: 1, originX: 25, originY: 25, kind: 'polytheism' });
    addRealm(game, 1, a.id);
    addRealm(game, 2, b.id);
    const s = addSettlement(game, 10, 20, 20, 1, 800, { [a.id]: 0.51, [b.id]: 0.49 });
    // a neighbour of each faith pulls from either side
    addSettlement(game, 11, 24, 20, 1, 800, { [a.id]: 1 });
    addSettlement(game, 12, 16, 20, 2, 800, { [b.id]: 1 });
    let flips = 0;
    game.ctx.events.on('settlementReligionChanged', () => flips++);
    // alternating small pushes that make the raw leader swap every time
    for (let i = 0; i < 200; i++) {
      api.convertSettlement(s.id, i % 2 === 0 ? b.id : a.id, 0.04);
    }
    expect(flips).toBe(0);
    stepDays(game, 360 * 60);
    expect(game.errorCount).toBe(0);
    expect(game.world.chronicle.filter((c) => c.text.startsWith(`${s.name} turns`)).length).toBeLessThanOrEqual(3);
    expect(flips).toBeLessThanOrEqual(3);
  });

  it('flips need a margin and a cooldown, but a decisive conversion goes through', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 20, originY: 20 });
    const b = api.createReligion({ cultureId: 1, originX: 25, originY: 25 });
    addRealm(game, 1, a.id);
    const s = addSettlement(game, 10, 20, 20, 1, 500, { [a.id]: 1 });
    const flips: [number, number][] = [];
    game.ctx.events.on('settlementReligionChanged', (e) => flips.push([e.fromId, e.toId]));
    api.convertSettlement(s.id, b.id, 0.6); // clear and decisive: flips at once
    expect(flips).toEqual([[a.id, b.id]]);
    api.convertSettlement(s.id, a.id, 0.2); // back to a lead of ~0.1 but inside the cooldown
    expect(dominant(s.religions)).toBe(a.id);
    expect(flips.length).toBe(1);
    stepDays(game, 360 * 7);
    game.ctx.api.religion.convertSettlement(s.id, a.id, 0.01); // after the cooldown the record catches up
    stepDays(game, 60);
    expect(flips.length).toBe(2);
    expect(flips[1]).toEqual([b.id, a.id]);
    // the realm capital's flips are notable (2); a plain village's are routine (1)
    expect(game.world.chronicle.filter((c) => c.text.includes('turns from')).every((c) => c.importance === 2)).toBe(true);
    const v = addSettlement(game, 11, 24, 24, 1, 300, { [a.id]: 1 });
    api.convertSettlement(v.id, b.id, 0.7);
    expect(game.world.chronicle.filter((c) => c.text.startsWith(`${v.name} turns`)).map((c) => c.importance)).toEqual([1]);
  });

  it('converts characters with a bio line', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 20, originY: 20 });
    const b = api.createReligion({ cultureId: 1, originX: 25, originY: 25 });
    const c = makeChar(500, { cultureId: 1, religionId: a.id });
    game.world.characters.set(c.id, c);
    api.convertCharacter(c.id, b.id);
    expect(c.religionId).toBe(b.id);
    expect(c.bio.length).toBe(1);
    api.convertCharacter(c.id, b.id);
    expect(c.bio.length).toBe(1);
  });

  it('state-religion pressure converts a small settlement over decades', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const folk = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'animism' });
    const state = api.createReligion({ cultureId: 1, originX: 30, originY: 30, kind: 'monotheism' });
    state.organized = true;
    state.fervor = 70;
    addRealm(game, 1, state.id, { tolerance: 0 });
    addSettlement(game, 10, 30, 30, 1, 900, { [state.id]: 1 });
    const s = addSettlement(game, 11, 33, 33, 1, 300, { [folk.id]: 1 });
    stepDays(game, 360 * 60);
    expect(game.errorCount).toBe(0);
    expect(dominant(s.religions)).toBe(state.id);
    const sum = Object.values(s.religions).reduce((x, y) => x + y, 0);
    expect(sum).toBeGreaterThan(0.999);
    expect(sum).toBeLessThan(1.001);
    expect(game.world.religions.get(state.id)!.followers).toBeGreaterThan(900);
  });

  it('is slow: a tolerant folk-faith realm keeps its people for decades', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const folk = api.createReligion({ cultureId: 1, originX: 20, originY: 20, kind: 'animism' });
    const state = api.createReligion({ cultureId: 1, originX: 30, originY: 30, kind: 'polytheism' });
    addRealm(game, 1, state.id, { tolerance: 2 });
    const s = addSettlement(game, 11, 33, 33, 1, 300, { [folk.id]: 1 });
    stepDays(game, 360 * 15);
    expect(dominant(s.religions)).toBe(folk.id);
  });

  it('forced conversion pushes an unrest modifier', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const folk = api.createReligion({ cultureId: 1, originX: 20, originY: 20 });
    const state = api.createReligion({ cultureId: 1, originX: 30, originY: 30 });
    addRealm(game, 1, state.id, { tolerance: 0 });
    const s = addSettlement(game, 11, 33, 33, 1, 300, { [folk.id]: 1 });
    stepDays(game, 60);
    expect(s.mods.some((m) => m.id === 'forced_conversion' && m.effects.unrest > 0)).toBe(true);
  });
});

describe('schism', () => {
  it('creates a child faith, a prophet and converts the local cluster', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const parent = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
    addRealm(game, 1, parent.id);
    addSettlement(game, 10, 12, 12, 1, 1000, { [parent.id]: 1 });
    addSettlement(game, 11, 20, 20, 1, 400, { [parent.id]: 1 });
    addSettlement(game, 12, 40, 40, 1, 400, { [parent.id]: 1 });
    let created = 0;
    game.ctx.events.on('religionCreated', (e) => e.parentId === parent.id && created++);
    const child = api.schism(parent.id, 11);
    expect(created).toBe(1);
    expect(child.parentId).toBe(parent.id);
    expect(child.founderId).not.toBeNull();
    const founder = game.world.characters.get(child.founderId!)!;
    expect(founder.religionId).toBe(child.id);
    expect(founder.role).toBe('prophet');
    expect(child.holySites).toEqual([11]);
    expect(game.world.settlements.get(11)!.isHolySiteOf).toContain(child.id);
    expect(game.world.settlements.get(11)!.religions[child.id]).toBeGreaterThan(0.4);
    expect(game.world.settlements.get(10)!.religions[child.id]).toBeGreaterThan(0); // near
    expect(game.world.settlements.get(12)!.religions[child.id] ?? 0).toBe(0); // far
    expect(child.tenets.join() + JSON.stringify(child.doctrines)).not.toBe(parent.tenets.join() + JSON.stringify(parent.doctrines));
    const chron = game.world.chronicle.filter((c) => c.category === 'religion' && c.importance >= 2);
    expect(chron.length).toBeGreaterThan(0);
    // heresy is hostile
    expect(api.hostility(parent.id, child.id)).toBeGreaterThanOrEqual(0.35);
    // the schism through an existing founder
    const f2 = makeChar(900, { cultureId: 1, religionId: parent.id, realmId: 1 });
    game.world.characters.set(f2.id, f2);
    const child2 = api.schism(parent.id, 10, f2.id);
    expect(child2.founderId).toBe(f2.id);
    expect(f2.religionId).toBe(child2.id);
  });
});

describe('naming', () => {
  it('never repeats a name, never stacks a qualifier, over many generations of faiths', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const names = new Set<string>();
    const quals = ['pure', 'reformed', 'new', 'old', 'unbound', 'true', 'renewed', 'elder', 'ancient', 'free', 'orthodox', 'greater', 'lesser'];
    const kinds = ['animism', 'ancestor_worship', 'polytheism', 'henotheism', 'monotheism', 'dualism', 'philosophy', 'mystery_cult', 'pantheism'] as const;
    let all: Religion[] = [];
    for (let i = 0; i < 40; i++) {
      all.push(api.createReligion({ cultureId: 1, originX: 20 + i, originY: 20, kind: kinds[i % kinds.length] }));
    }
    for (let gen = 0; gen < 4; gen++) {
      const next: Religion[] = [];
      for (const p of all) next.push(api.createReligion({ cultureId: 1, originX: 25, originY: 25, parentId: p.id }));
      all = next;
    }
    let total = 0;
    for (const r of game.world.religions.values()) {
      total++;
      expect(names.has(r.name.toLowerCase())).toBe(false);
      names.add(r.name.toLowerCase());
      const words = r.name.toLowerCase().split(/\s+/);
      expect(words.filter((w) => quals.includes(w)).length).toBeLessThanOrEqual(1);
      words.forEach((w, i) => i > 0 && expect(w).not.toBe(words[i - 1]));
      expect(r.adherent.length).toBeGreaterThan(0);
    }
    expect(total).toBe(200);
    // plenty of variety in the opening words of names
    const heads = new Set(Array.from(game.world.religions.values()).map((r) => r.name.split(/\s+/).slice(0, 2).join(' ').replace(/\p{Lu}[a-z']+(?=\s)/gu, 'X')));
    expect(heads.size).toBeGreaterThan(12);
  });

  it('a reformation can rename the parent as Old Believers without clashing', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    let renamed = 0;
    for (let i = 0; i < 40; i++) {
      const parent = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
      const before = parent.name;
      addRealm(game, 100 + i, parent.id);
      const s = addSettlement(game, 200 + i, 12, 12, 100 + i, 1000, { [parent.id]: 1 });
      const ruler = makeChar(5000 + i, { cultureId: 1, religionId: parent.id, realmId: 100 + i });
      ruler.rulerOf = 100 + i;
      game.world.characters.set(ruler.id, ruler);
      const child = api.schism(parent.id, s.id, ruler.id);
      expect(child.ext.lineage.reason).toBe('reformation');
      if (parent.name !== before) {
        renamed++;
        expect(parent.ext.formerName).toBe(before);
      }
    }
    const lower = Array.from(game.world.religions.values()).map((r) => r.name.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
    expect(renamed).toBeGreaterThan(5);
  });
});

describe('missionaries and pilgrims', () => {
  it('a missionary walks to a distant settlement and converts a share', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const mish = api.createReligion({ cultureId: 1, originX: 8, originY: 8, kind: 'monotheism' });
    mish.organized = true;
    mish.doctrines.proselytism = 2;
    mish.doctrines.holyWar = false;
    const folk = api.createReligion({ cultureId: 1, originX: 40, originY: 40, kind: 'animism' });
    folk.doctrines.pluralism = 2;
    folk.tenets = ['tolerance_of_strangers', 'sacred_groves'];
    addRealm(game, 1, mish.id, { tolerance: 2 });
    addRealm(game, 2, folk.id, { tolerance: 2 });
    addSettlement(game, 10, 8, 8, 1, 1200, { [mish.id]: 1 });
    const target = addSettlement(game, 11, 35, 20, 2, 400, { [folk.id]: 1 });
    // the realm of the target does not push anything: realm faith == folk faith
    let seen = false;
    let walked = 0;
    for (let d = 0; d < 360 * 40 && !seen; d++) {
      game.step();
      for (const u of game.world.units.values()) {
        if (u.kind === 'missionary' && u.religionId === mish.id) {
          seen = true;
          expect(u.ownerModule).toBe('religion');
          expect(u.toSettlementId).toBe(11);
        }
      }
    }
    expect(seen).toBe(true);
    // follow it to the end
    for (let d = 0; d < 360 * 3; d++) {
      game.step();
      if (![...game.world.units.values()].some((u) => u.kind === 'missionary')) break;
      walked++;
    }
    expect(walked).toBeGreaterThan(10);
    expect(target.religions[mish.id] ?? 0).toBeGreaterThan(0);
    expect([...game.world.units.values()].filter((u) => u.kind === 'missionary').length).toBeLessThanOrEqual(25);
    expect(game.errorCount).toBe(0);
  });

  it('pilgrims appear and vanish', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const f = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
    addRealm(game, 1, f.id);
    const site = addSettlement(game, 10, 10, 10, 1, 1500, { [f.id]: 1 });
    addSettlement(game, 11, 30, 10, 1, 500, { [f.id]: 1 });
    let pilgrims = 0;
    for (let d = 0; d < 360 * 20; d++) {
      game.step();
      pilgrims = Math.max(pilgrims, [...game.world.units.values()].filter((u) => u.kind === 'pilgrim').length);
    }
    expect(pilgrims).toBeGreaterThan(0);
    expect(pilgrims).toBeLessThanOrEqual(15);
    expect(f.holySites).toContain(site.id);
    expect(game.errorCount).toBe(0);
  });
});

describe('lifecycle', () => {
  it('tracks followers monthly and extinguishes dead faiths after five years', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10 });
    const b = api.createReligion({ cultureId: 1, originX: 30, originY: 30 });
    addRealm(game, 1, a.id);
    const s = addSettlement(game, 10, 10, 10, 1, 1000, { [a.id]: 0.8, [b.id]: 0.2 });
    stepDays(game, 30);
    expect(a.followers).toBe(800);
    expect(b.followers).toBe(200);
    s.religions = { [a.id]: 1 };
    stepDays(game, 30);
    expect(b.followers).toBe(0);
    stepDays(game, 360 * 4);
    expect(b.extinctTick).toBeNull();
    stepDays(game, 360 * 2);
    expect(b.extinctTick).not.toBeNull();
    expect(game.world.chronicle.some((c) => c.importance === 2 && c.text.includes(b.name))).toBe(true);
    expect(a.extinctTick).toBeNull();
  });

  it('organises a folk faith when it is large, urban and literate', () => {
    const game = setup();
    addCulture(game, 1, { innovations: ['writing'] });
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
    a.organized = false;
    a.doctrines.clergy = 'shamans';
    a.doctrines.headOfFaith = 'none';
    addRealm(game, 1, a.id);
    for (let i = 0; i < 5; i++) addSettlement(game, 10 + i, 10 + i * 4, 10, 1, 2200, { [a.id]: 1 });
    stepDays(game, 360 * 120);
    expect(a.organized).toBe(true);
    expect(a.doctrines.clergy).not.toBe('shamans');
    expect(game.world.chronicle.some((c) => c.text.includes('scripture'))).toBe(true);
  });

  it('does not organise a small rural faith', () => {
    const game = setup();
    addCulture(game, 1, { innovations: ['writing'] });
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
    a.organized = false;
    addRealm(game, 1, a.id);
    addSettlement(game, 10, 10, 10, 1, 2000, { [a.id]: 1 });
    stepDays(game, 360 * 60);
    expect(a.organized).toBe(false);
  });

  it('keeps a head of faith and replaces a dead one', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'monotheism' });
    a.organized = true;
    a.doctrines.headOfFaith = 'spiritual';
    addRealm(game, 1, a.id);
    addSettlement(game, 10, 10, 10, 1, 2000, { [a.id]: 1 });
    stepDays(game, 60);
    expect(a.headId).not.toBeNull();
    const head = game.world.characters.get(a.headId!)!;
    expect(head.role).toBe('priest');
    expect(head.religionId).toBe(a.id);
    head.deathTick = game.world.tick;
    game.ctx.events.emit('characterDied', { characterId: head.id, cause: 'old_age', killerId: null });
    expect(a.headId).not.toBeNull();
    expect(a.headId).not.toBe(head.id);
  });

  it('adds and drops holy sites; destroyed settlements are removed', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
    addRealm(game, 1, a.id);
    const s = addSettlement(game, 10, 10, 10, 1, 2000, { [a.id]: 1 });
    game.ctx.events.emit('settlementFounded', { settlementId: s.id });
    expect(a.holySites).toEqual([10]);
    expect(s.isHolySiteOf).toContain(a.id);
    game.world.settlements.delete(10);
    game.ctx.events.emit('settlementDestroyed', { settlementId: 10, realmId: 1, cause: 'test', x: 10, y: 10 });
    expect(a.holySites).toEqual([]);
  });

  it('venerates or demonises the player-god at +-60 favour', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10, kind: 'polytheism' });
    const b = api.createReligion({ cultureId: 1, originX: 20, originY: 10, kind: 'polytheism' });
    const resistBefore = api.modifier(b.id, 'conversionResist');
    const n = a.deities.length;
    api.addDivineFavor(a.id, 50);
    expect(a.deities.length).toBe(n);
    api.addDivineFavor(a.id, 20);
    expect(a.divineFavor).toBe(70);
    expect(a.deities.length).toBe(n + 1);
    expect(a.deities.some((d) => d.epithet === 'the Watcher Above')).toBe(true);
    api.addDivineFavor(a.id, 500);
    expect(a.divineFavor).toBe(100);
    expect(a.deities.length).toBe(n + 1);
    api.addDivineFavor(b.id, -80);
    expect(b.ext.favorState).toBe('devil');
    expect(api.modifier(b.id, 'conversionResist')).toBeGreaterThan(resistBefore + 0.1);
    expect(b.fervor).toBeGreaterThan(55);
    // drifts slowly back toward zero
    addRealm(game, 1, a.id);
    stepDays(game, 360 * 3);
    expect(a.divineFavor).toBeLessThan(100);
    expect(a.divineFavor).toBeGreaterThan(70);
  });

  it('wars: a holy-war victory lifts fervor', () => {
    const game = setup();
    addCulture(game, 1);
    const api = game.ctx.api.religion;
    const a = api.createReligion({ cultureId: 1, originX: 10, originY: 10 });
    const b = api.createReligion({ cultureId: 1, originX: 20, originY: 10 });
    addRealm(game, 1, a.id);
    addRealm(game, 2, b.id);
    game.world.wars.set(77, { id: 77, name: 'w', startTick: 0, endTick: 5, attackerId: 1, defenderId: 2, attackers: [1], defenders: [2], cb: { kind: 'holy_war', targetSettlementIds: [], claimantId: null }, warScore: 50, battles: [], attackerCasualties: 0, defenderCasualties: 0, result: 'attacker' } as any);
    const fa = a.fervor;
    const fb = b.fervor;
    game.ctx.events.emit('warEnded', { warId: 77, result: 'attacker' });
    expect(a.fervor).toBeGreaterThan(fa);
    expect(b.fervor).toBeLessThan(fb);
  });
});

describe('long-run world', () => {
  it('spawns schisms over a few centuries and stays healthy', () => {
    const game = setup({ width: 96, height: 96 });
    const { world, ctx } = game;
    addCulture(game, 1);
    const api = ctx.api.religion;
    // a patchwork of realms and settlements with a handful of root faiths
    const faiths: Religion[] = [];
    for (let i = 0; i < 6; i++) faiths.push(api.createReligion({ cultureId: 1, originX: 15 + i * 12, originY: 20 + (i % 2) * 30 }));
    let sid = 100;
    for (let i = 0; i < 6; i++) {
      addRealm(game, 10 + i, faiths[i].id, { tolerance: 1, rank: 3 });
      for (let k = 0; k < 6; k++) {
        addSettlement(game, sid++, 8 + i * 12 + (k % 3) * 4, 15 + (i % 2) * 30 + Math.floor(k / 3) * 4, 10 + i, 600 + k * 150, { [faiths[i].id]: 1 });
      }
      faiths[i].organized = true;
      faiths[i].fervor = 30;
    }
    ctx.events.emit('worldReady', {});
    const before = world.religions.size;
    stepDays(game, 360 * 300);
    expect(game.errorCount).toBe(0);
    const schisms = world.religions.size - before;
    const living = [...world.religions.values()].filter((r) => r.extinctTick === null).length;
    console.log(`religions created by schism in 300y: ${schisms}, living: ${living}, chronicle: ${world.chronicle.length}`);
    expect(schisms).toBeGreaterThanOrEqual(3);
    expect(living).toBeGreaterThanOrEqual(5);
    expect(living).toBeLessThanOrEqual(40);
    for (const s of world.settlements.values()) {
      const sum = Object.values(s.religions).reduce((x, y) => x + y, 0);
      expect(Math.abs(sum - 1)).toBeLessThan(0.01);
    }
  });
});

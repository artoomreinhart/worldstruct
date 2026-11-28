// Test helpers for the politics module: a test game with fake characters / culture / religion / military.

import { vi } from 'vitest';
import type { Character, Culture, Id, Religion, Settlement, War } from '../core/types';
import { makeTestGame } from '../core/testing';
import { years } from '../core/util';
import { install } from './index';

export function mkGame() {
  const game = makeTestGame([install]);
  const { ctx, world } = game;
  const state = {
    strengths: new Map<Id, number>(),
    names: 0,
    heirsFn: null as null | ((id: Id) => Id[]),
    wars: [] as War[],
  };

  function addChar(o: Partial<Character> = {}): Character {
    const id = ctx.newId();
    const c: Character = {
      id,
      name: 'Char' + id,
      epithet: '',
      sex: 'm',
      birthTick: world.tick - years(30),
      deathTick: null,
      deathCause: null,
      dynastyId: null,
      fatherId: null,
      motherId: null,
      spouseIds: [],
      childIds: [],
      cultureId: 1,
      religionId: 1,
      traits: [],
      skills: { diplomacy: 8, martial: 8, stewardship: 8, intrigue: 8, learning: 8, prowess: 8 },
      health: 5,
      fertility: 0.5,
      piety: 0,
      prestige: 0,
      stress: 0,
      realmId: null,
      rulerOf: null,
      role: 'courtier',
      armyId: null,
      relations: {},
      claims: [],
      scheme: null,
      mods: [],
      bio: [],
      portraitSeed: 0,
      favorite: false,
      ext: {},
      ...o,
    };
    world.characters.set(id, c);
    return c;
  }

  function addChild(parent: Character, o: Partial<Character> = {}): Character {
    const c = addChar({
      fatherId: parent.sex === 'm' ? parent.id : null,
      motherId: parent.sex === 'f' ? parent.id : null,
      dynastyId: parent.dynastyId,
      realmId: parent.realmId,
      birthTick: world.tick - years(20),
      cultureId: parent.cultureId,
      religionId: parent.religionId,
      ...o,
    });
    parent.childIds.push(c.id);
    return c;
  }

  const api = ctx.api as any;
  api.characters = {
    createCharacter: (o: any) =>
      addChar({
        cultureId: o.cultureId,
        religionId: o.religionId,
        birthTick: world.tick - years(o.age ?? 30),
        realmId: o.realmId ?? null,
        role: o.role ?? 'courtier',
        sex: o.sex ?? 'm',
        dynastyId: o.dynastyId ?? null,
      }),
    createDynasty: (cultureId: Id, founderId: Id | null) => {
      const id = ctx.newId();
      const d = {
        id,
        name: 'Dyn' + id,
        founderId,
        cultureId,
        foundedTick: world.tick,
        renown: 0,
        memberIds: founderId !== null ? [founderId] : [],
        heraldrySeed: 0,
        motto: '',
      };
      world.dynasties.set(id, d);
      return d;
    },
    heirs: (id: Id) => {
      if (state.heirsFn) return state.heirsFn(id);
      const c = world.characters.get(id);
      if (!c) return [];
      return c.childIds
        .map((i) => world.characters.get(i)!)
        .filter((x) => x && x.deathTick === null)
        .sort((a, b) => a.birthTick - b.birthTick)
        .map((x) => x.id);
    },
    personality: () => ({
      boldness: 0,
      ambition: 0,
      greed: 0,
      honor: 0,
      compassion: 0,
      zeal: 0,
      rationality: 0,
      sociability: 0,
      vengefulness: 0,
    }),
    opinion: () => 0,
    appointCouncil: () => ({}),
    moveToRealm: (id: Id, realmId: Id | null) => {
      const c = world.characters.get(id);
      if (c) c.realmId = realmId;
    },
    courtOf: (rid: Id) => [...world.characters.values()].filter((c) => c.realmId === rid && c.deathTick === null),
    fullName: (id: Id) => world.characters.get(id)?.name ?? '?',
    kill: (id: Id) => {
      const c = world.characters.get(id);
      if (!c) return;
      c.deathTick = world.tick;
      c.deathCause = 'old_age';
      ctx.events.emit('characterDied', { characterId: id, cause: 'old_age', killerId: null });
    },
  };
  api.culture = {
    name: () => 'Realm' + ++state.names,
    acceptance: (a: Id, b: Id) => (a === b ? 1 : 0.5),
    modifier: () => 0,
  };
  api.religion = {
    hostility: (a: Id, b: Id) => (a === b ? 0 : 0.6),
    canHolyWar: () => false,
    modifier: () => 0,
  };
  const military = {
    declareWar: vi.fn((a: Id, d: Id, cb: any) => {
      const war = { id: ctx.newId(), attackerId: a, defenderId: d, attackers: [a], defenders: [d], cb, endTick: null } as any;
      state.wars.push(war);
      return war as War;
    }),
    strength: (id: Id) => state.strengths.get(id) ?? 10,
    removeFromWars: vi.fn(),
    spawnArmy: vi.fn((o: any) => ({ id: ctx.newId(), ...o })),
    disbandArmy: vi.fn(),
    warsOf: () => [] as War[],
    areAtWar: () => false,
  };
  api.military = military;

  world.cultures.set(1, mkCulture(1));
  world.religions.set(1, mkReligion(1));
  world.religions.set(2, mkReligion(2));

  let sx = 6;
  function addSettlement(realmId: Id, o: Partial<Settlement> = {}): Settlement {
    const id = ctx.newId();
    const s: Settlement = {
      id,
      name: 'Town' + id,
      x: o.x ?? sx,
      y: o.y ?? 10,
      foundedTick: 0,
      realmId,
      pop: 300,
      tier: 1,
      cultures: { 1: 1 },
      religions: { 1: 1 },
      food: 0,
      wealth: 0,
      taxIncome: 3,
      manpower: 40,
      manpowerMax: 40,
      prosperity: 50,
      unrest: 0,
      devastation: 0,
      development: 0,
      fortLevel: 0,
      garrison: 0,
      tiles: [],
      buildings: [],
      occupiedBy: null,
      siegedBy: null,
      plague: null,
      tradeLinks: [],
      isHolySiteOf: [],
      mods: [],
      ext: {},
      ...o,
    };
    sx += 3;
    world.settlements.set(id, s);
    const r = world.realms.get(realmId);
    if (r) {
      r.settlementIds.push(id);
      if (r.capitalId === -1) r.capitalId = id;
    }
    return s;
  }

  return { game, ctx, world, api, politics: ctx.api.politics, state, addChar, addChild, addSettlement, military };
}

export function mkCulture(id: Id): Culture {
  return {
    id,
    name: 'Culture' + id,
    color: 0,
    parentId: null,
    heritageId: 1,
    foundedTick: 0,
    extinctTick: null,
    originX: 0,
    originY: 0,
    ethos: 'warlike',
    values: { militarism: 0, piety: 0, tradition: 0, collectivism: 0, hierarchy: 0, xenophobia: 0, mercantilism: 0 },
    traditions: [],
    innovations: [],
    era: 1,
    archStyle: 'timber',
    genderLaw: 'male_preference',
    skinTone: 0.5,
    hairTone: 0,
    population: 0,
    ext: {},
  };
}

export function mkReligion(id: Id): Religion {
  return {
    id,
    name: 'Faith' + id,
    adherent: 'Faithful',
    color: 0,
    parentId: null,
    foundedTick: 0,
    extinctTick: null,
    founderId: null,
    originX: 0,
    originY: 0,
    kind: 'animism',
    deities: [],
    tenets: [],
    doctrines: {
      clergy: 'none',
      headOfFaith: 'none',
      proselytism: 1,
      pluralism: 1,
      holyWar: false,
      marriage: 'monogamy',
      gender: 'any_clergy',
      afterlife: 'ancestors',
      sacrifice: 'none',
    },
    organized: false,
    holySites: [],
    headId: null,
    fervor: 50,
    divineFavor: 0,
    followers: 0,
    symbolSeed: 0,
    ext: {},
  };
}

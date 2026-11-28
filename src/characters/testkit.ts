// Shared helpers for the characters tests: fake culture/religion/politics APIs and plain-object realms.

import type { Ctx } from '../core/api';
import type { Game } from '../core/game';
import { makeTestGame } from '../core/testing';
import type { Character, GenderLaw, Id, Realm, SuccessionLaw } from '../core/types';
import { install } from './index';

export interface Kit {
  game: Game;
  ctx: Ctx;
  api: Ctx['api']['characters'];
  rulerChanges: number;
  addCulture(genderLaw?: GenderLaw): Id;
  addReligion(marriage?: 'monogamy' | 'polygamy' | 'concubinage'): Id;
  addRealm(o: { cultureId: Id; religionId: Id; x?: number; y?: number; rank?: number; succession?: SuccessionLaw; genderLaw?: GenderLaw }): Realm;
  /** Create a dynasty + ruler, seat them and announce the realm. */
  crown(realm: Realm, age?: number, o?: { sex?: 'm' | 'f'; traits?: string[]; name?: string }): Character;
}

export function setup(seed = 1): Kit {
  const game = makeTestGame([install], { seed });
  const { ctx, world } = game;
  let nameN = 0;
  const kit: Kit = {
    game,
    ctx,
    api: ctx.api.characters,
    rulerChanges: 0,
    addCulture(genderLaw = 'male_preference') {
      const id = ctx.newId();
      world.cultures.set(id, {
        id, name: 'Culture' + id, color: 0, parentId: null, heritageId: id, foundedTick: 0, extinctTick: null, originX: 0, originY: 0,
        ethos: 'courtly', values: { militarism: 0, piety: 0, tradition: 0, collectivism: 0, hierarchy: 0, xenophobia: 0, mercantilism: 0 },
        traditions: [], innovations: [], era: 1, archStyle: 'stone', genderLaw, skinTone: 0.5, hairTone: 1, population: 0, ext: {},
      } as any);
      return id;
    },
    addReligion(marriage = 'monogamy') {
      const id = ctx.newId();
      world.religions.set(id, {
        id, name: 'Faith' + id, adherent: 'Adherents', color: 0, parentId: null, foundedTick: 0, extinctTick: null, founderId: null,
        originX: 0, originY: 0, kind: 'polytheism', deities: [], tenets: [],
        doctrines: { clergy: 'priesthood', headOfFaith: 'none', proselytism: 1, pluralism: 1, holyWar: false, marriage, gender: 'any_clergy', afterlife: 'paradise', sacrifice: 'none' },
        organized: true, holySites: [], headId: null, fervor: 50, divineFavor: 0, followers: 0, symbolSeed: 1, ext: {},
      } as any);
      return id;
    },
    addRealm(o) {
      const id = ctx.newId();
      const realm: Realm = {
        id, name: 'Realm' + id, color: 0, foundedTick: world.tick, destroyedTick: null, rulerId: null, capitalId: -1, settlementIds: [],
        liegeId: null, vassalIds: [], rank: o.rank ?? 2, government: 'feudal', succession: o.succession ?? 'primogeniture',
        genderLaw: o.genderLaw ?? 'male_preference', centralization: 1, tolerance: 1, cultureId: o.cultureId, religionId: o.religionId,
        treasury: 0, income: 0, stability: 60, legitimacy: 60, prestige: 0, relations: {}, claims: [], warIds: [], factions: [],
        council: {}, landless: false, mods: [], ext: {},
      };
      world.realms.set(id, realm);
      const sid = ctx.newId();
      world.settlements.set(sid, {
        id: sid, name: 'Town' + sid, x: o.x ?? 10, y: o.y ?? 10, foundedTick: 0, realmId: id, pop: 500, tier: 2, cultures: { [o.cultureId]: 1 },
        religions: { [o.religionId]: 1 }, food: 0, wealth: 0, taxIncome: 0, manpower: 0, manpowerMax: 0, prosperity: 50, unrest: 0,
        devastation: 0, development: 0, fortLevel: 0, garrison: 0, tiles: [], buildings: [], occupiedBy: null, siegedBy: null,
        plague: null, tradeLinks: [], isHolySiteOf: [], mods: [], ext: {},
      } as any);
      realm.settlementIds.push(sid);
      realm.capitalId = sid;
      return realm;
    },
    crown(realm, age = 30, o = {}) {
      const dyn = ctx.api.characters.createDynasty(realm.cultureId, null);
      const c = ctx.api.characters.createCharacter({
        cultureId: realm.cultureId, religionId: realm.religionId, dynastyId: dyn.id, age, realmId: realm.id, sex: o.sex, traits: o.traits, name: o.name,
      });
      dyn.founderId = c.id;
      ctx.api.politics.setRuler(realm.id, c.id, 'founding');
      ctx.events.emit('realmCreated', { realmId: realm.id });
      return c;
    },
  };

  ctx.api.culture = {
    personName: (_c: Id, sex: string) => (sex === 'm' ? 'Aldric' : 'Ysolde') + String.fromCharCode(97 + (nameN++ % 26)),
    name: () => 'House' + nameN++,
    acceptance: (a: Id, b: Id) => (a === b ? 1 : 0.4),
  } as any;
  ctx.api.religion = { hostility: (a: Id, b: Id) => (a === b ? 0 : 0.5) } as any;
  ctx.api.military = { areAtWar: () => false } as any;
  ctx.api.politics = {
    rulerTitle: (_r: Id, sex: string) => (sex === 'f' ? 'Queen' : 'King'),
    setRuler(realmId: Id, charId: Id | null, reason: string) {
      const realm = world.realms.get(realmId);
      if (!realm) return;
      const old = realm.rulerId;
      if (old !== null) {
        const oc = world.characters.get(old);
        if (oc && oc.rulerOf === realmId) oc.rulerOf = null;
      }
      realm.rulerId = charId;
      if (charId !== null) {
        const nc = world.characters.get(charId);
        if (nc) nc.rulerOf = realmId;
      }
      kit.rulerChanges++;
      ctx.events.emit('rulerChanged', { realmId, oldRulerId: old, newRulerId: charId, reason });
    },
  } as any;
  kit.api = ctx.api.characters;
  return kit;
}

// Test fixtures for the military module (not production code).

import type { Apis } from '../core/api';
import type { Game } from '../core/game';
import { createGame } from '../core/game';
import { stubApi } from '../core/stub';
import { makeTestGame } from '../core/testing';
import type { Character, Id, Realm, RealmRelation, Settlement, World } from '../core/types';
import { install } from './index';

export interface Calls {
  transfer: { sid: Id; to: Id; reason: string }[];
  setLiege: { vassal: Id; liege: Id | null }[];
  setRuler: { realm: Id; ch: Id | null; reason: string }[];
  destroyRealm: { realm: Id; reason: string }[];
  opinion: { a: Id; b: Id; delta: number }[];
  popLoss: { sid: Id; n: number }[];
  damageArea: { x: number; y: number; sev: number; cause: string }[];
  kill: { id: Id; cause: string }[];
  traits: { id: Id; trait: string }[];
}

export interface Kit {
  game: Game;
  world: World;
  calls: Calls;
  allies: Map<Id, Id[]>;
  commanders: Map<Id, Id>;
  events: { warEnded: number[]; warDeclared: number[]; battle: number };
  run(days: number): void;
  mil: Apis['military'];
}

export function makeRealm(world: World, id: Id, name: string, opts: Partial<Realm> = {}): Realm {
  const r: Realm = {
    id,
    name,
    color: 0xff0000,
    foundedTick: 0,
    destroyedTick: null,
    rulerId: null,
    capitalId: -1,
    settlementIds: [],
    liegeId: null,
    vassalIds: [],
    rank: 2,
    government: 'feudal',
    succession: 'primogeniture',
    genderLaw: 'equal',
    centralization: 1,
    tolerance: 1,
    cultureId: 1,
    religionId: 1,
    treasury: 100,
    income: 0,
    stability: 60,
    legitimacy: 60,
    prestige: 10,
    relations: {},
    claims: [],
    warIds: [],
    factions: [],
    council: {},
    landless: false,
    mods: [],
    ext: {},
    ...opts,
  };
  world.realms.set(id, r);
  return r;
}

export function makeSettlement(world: World, realm: Realm, id: Id, x: number, y: number, opts: Partial<Settlement> = {}): Settlement {
  const s: Settlement = {
    id,
    name: `Town${id}`,
    x,
    y,
    foundedTick: 0,
    realmId: realm.id,
    pop: 1000,
    tier: 2,
    cultures: { 1: 1 },
    religions: { 1: 1 },
    food: 100,
    wealth: 200,
    taxIncome: 10,
    manpower: 100,
    manpowerMax: 150,
    prosperity: 50,
    unrest: 0,
    devastation: 0,
    development: 30,
    fortLevel: 0,
    garrison: 20,
    tiles: [],
    buildings: [],
    occupiedBy: null,
    siegedBy: null,
    plague: null,
    tradeLinks: [],
    isHolySiteOf: [],
    mods: [],
    ext: {},
    ...opts,
  };
  world.settlements.set(id, s);
  realm.settlementIds.push(id);
  if (realm.capitalId === -1) realm.capitalId = id;
  return s;
}

export function makeCharacter(world: World, id: Id, realmId: Id | null, martial = 8): Character {
  const c = {
    id,
    name: `Char${id}`,
    epithet: '',
    sex: 'm',
    birthTick: -9000,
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
    skills: { diplomacy: 8, martial, stewardship: 8, intrigue: 8, learning: 8, prowess: 8 },
    health: 8,
    fertility: 0.5,
    piety: 0,
    prestige: 0,
    stress: 0,
    realmId,
    rulerOf: null,
    role: 'commander',
    armyId: null,
    relations: {},
    claims: [],
    scheme: null,
    mods: [],
    bio: [],
    portraitSeed: 1,
    favorite: false,
    ext: {},
  } as Character;
  world.characters.set(id, c);
  return c;
}

/** A fresh test game, or (with `from`) the same stubs and fakes around an already existing (e.g. loaded) world. */
export function setup(from?: World): Kit {
  let game: Game;
  if (from) {
    const stubs = (c: Parameters<typeof install>[0]): void => {
      for (const n of ['worldgen', 'society', 'culture', 'religion', 'characters', 'politics', 'military', 'powers'] as const) (c.api as any)[n] = stubApi(n);
    };
    const prevWarn = console.warn;
    console.warn = () => {};
    try {
      game = createGame(from, [stubs, install]);
    } finally {
      console.warn = prevWarn;
    }
  } else game = makeTestGame([install]);
  const { ctx, world } = game;
  if (!from) world.nextId = 1000;
  const calls: Calls = {
    transfer: [],
    setLiege: [],
    setRuler: [],
    destroyRealm: [],
    opinion: [],
    popLoss: [],
    damageArea: [],
    kill: [],
    traits: [],
  };
  const allies = new Map<Id, Id[]>();
  const commanders = new Map<Id, Id>();
  const events = { warEnded: [] as number[], warDeclared: [] as number[], battle: 0 };
  ctx.events.on('warEnded', (e) => events.warEnded.push(e.warId));
  ctx.events.on('warDeclared', (e) => events.warDeclared.push(e.warId));
  ctx.events.on('battleFought', () => events.battle++);

  const api = ctx.api as any;
  api.culture = { modifier: () => 0 };
  api.religion = { modifier: () => 0 };
  api.characters = {
    pickCommander: (realmId: Id) => commanders.get(realmId) ?? null,
    personality: () => ({ boldness: 0, ambition: 0, greed: 0, honor: 0, compassion: 0, zeal: 0, rationality: 0, sociability: 0, vengefulness: 0 }),
    kill: (id: Id, cause: string) => {
      calls.kill.push({ id, cause });
      const c = world.characters.get(id);
      if (c) {
        c.deathTick = world.tick;
        c.deathCause = cause as any;
      }
      ctx.events.emit('characterDied', { characterId: id, cause: cause as any, killerId: null });
    },
    addTrait: (id: Id, trait: string) => calls.traits.push({ id, trait }),
  };
  api.society = {
    applyPopLoss: (sid: Id, n: number) => {
      calls.popLoss.push({ sid, n });
      const s = world.settlements.get(sid);
      if (s) s.pop = Math.max(1, s.pop - n);
      return n;
    },
    damageArea: (x: number, y: number, _r: number, sev: number, cause: string) => calls.damageArea.push({ x, y, sev, cause }),
    nearestSettlement: (x: number, y: number, maxDist: number) => {
      let best: Settlement | null = null;
      let bd = maxDist;
      for (const s of world.settlements.values()) {
        const d = Math.hypot(s.x - x, s.y - y);
        if (d <= bd) {
          bd = d;
          best = s;
        }
      }
      return best;
    },
  };
  api.politics = {
    relation: (a: Id, b: Id): RealmRelation => {
      const r = world.realms.get(a)!;
      return (r.relations[b] ??= {
        opinion: 0,
        alliance: false,
        truceUntil: 0,
        tradePact: false,
        paysTributeTo: false,
        rivalry: false,
        marriageTies: 0,
        lastWarTick: -1,
      });
    },
    alliesOf: (id: Id) => allies.get(id) ?? [],
    addOpinion: (a: Id, b: Id, delta: number) => calls.opinion.push({ a, b, delta }),
    fullName: (id: Id) => `Kingdom of ${world.realms.get(id)?.name}`,
    transferSettlement: (sid: Id, to: Id, reason: string) => {
      calls.transfer.push({ sid, to, reason });
      const s = world.settlements.get(sid)!;
      const from = world.realms.get(s.realmId)!;
      from.settlementIds = from.settlementIds.filter((i) => i !== sid);
      s.realmId = to;
      s.occupiedBy = null;
      world.realms.get(to)!.settlementIds.push(sid);
      if (from.settlementIds.length === 0 && !from.landless) {
        calls.destroyRealm.push({ realm: from.id, reason: 'landless' });
        (ctx.api.military as any).removeFromWars(from.id);
        from.destroyedTick = world.tick;
        ctx.events.emit('realmDestroyed', { realmId: from.id, reason: 'landless', absorbedById: to });
      }
      ctx.events.emit('settlementTransferred', { settlementId: sid, fromRealmId: from.id, toRealmId: to, reason });
    },
    setLiege: (v: Id, l: Id | null) => calls.setLiege.push({ vassal: v, liege: l }),
    setRuler: (realm: Id, ch: Id | null, reason: string) => calls.setRuler.push({ realm, ch, reason }),
    destroyRealm: (realm: Id, reason: string) => {
      calls.destroyRealm.push({ realm, reason });
      (ctx.api.military as any).removeFromWars(realm);
      const r = world.realms.get(realm);
      if (r) r.destroyedTick = world.tick;
      ctx.events.emit('realmDestroyed', { realmId: realm, reason, absorbedById: null });
    },
  };

  if (from) ctx.events.emit('worldReady', {});
  return {
    game,
    world,
    calls,
    allies,
    commanders,
    events,
    mil: ctx.api.military,
    run(days: number) {
      for (let i = 0; i < days; i++) game.step();
      if (game.errorCount > 0) throw new Error(game.lastErrors.join('\n'));
    },
  };
}

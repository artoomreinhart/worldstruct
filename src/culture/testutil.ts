// Test helpers: build fake settlements/realms directly in the world.
import type { Game } from '../core/game';
import type { Id, Realm, Settlement } from '../core/types';
import { makeTestGame } from '../core/testing';
import { install } from './index';

export function makeGame(seed = 1, size = 48): Game {
  return makeTestGame([install], { seed, width: size, height: size });
}

export function mkRealm(g: Game, cultureId: Id, over: Partial<Realm> = {}): Realm {
  const id = g.ctx.newId();
  const r: Realm = {
    id, name: 'R' + id, color: 0xffffff, foundedTick: 0, destroyedTick: null, rulerId: null, capitalId: -1,
    settlementIds: [], liegeId: null, vassalIds: [], rank: 1, government: 'tribal', succession: 'strongest',
    genderLaw: 'male_preference', centralization: 1, tolerance: 1, cultureId, religionId: 0, treasury: 0, income: 0,
    stability: 50, legitimacy: 50, prestige: 0, relations: {}, claims: [], warIds: [], factions: [], council: {},
    landless: false, mods: [], ext: {}, ...over,
  };
  g.world.realms.set(id, r);
  return r;
}

export function mkSettlement(g: Game, realm: Realm, x: number, y: number, pop: number, cultures: Record<Id, number>, over: Partial<Settlement> = {}): Settlement {
  const id = g.ctx.newId();
  const s: Settlement = {
    id, name: 'Town' + id, x, y, foundedTick: 0, realmId: realm.id, pop, tier: pop >= 3000 ? 3 : pop >= 800 ? 2 : pop >= 150 ? 1 : 0,
    cultures: { ...cultures }, religions: { 0: 1 }, food: 0, wealth: 0, taxIncome: 0, manpower: 0, manpowerMax: 0,
    prosperity: 50, unrest: 0, devastation: 0, development: 0, fortLevel: 0, garrison: 0, tiles: [],
    buildings: new Array(24).fill(0), occupiedBy: null, siegedBy: null, plague: null, tradeLinks: [], isHolySiteOf: [],
    mods: [], ext: {}, ...over,
  };
  g.world.settlements.set(id, s);
  realm.settlementIds.push(id);
  if (realm.capitalId < 0) realm.capitalId = id;
  return s;
}

export function runYears(g: Game, n: number): void {
  const ticks = n * 360;
  for (let i = 0; i < ticks; i++) g.step();
}

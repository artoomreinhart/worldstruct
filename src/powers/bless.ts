// Blessings: timed modifiers and boons for settlements, realms and rulers.

import type { PowerUse } from '../core/api';
import { MAX_ERA, Structure } from '../core/constants';
import { forEachInRadius, markDirtyRect } from '../core/grid';
import { addMod, dominant, years } from '../core/util';
import {
  characterFor, def, effect, fail, favorOfReligions, favorOfSettlements, ok, realmFor, realmName, settlementFor,
  settlementsNear, type Env, type Impl,
} from './shared';

function blessSettlement(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  addMod(s.mods, {
    id: 'divine_blessing',
    label: 'Divine Blessing',
    untilTick: env.world.tick + years(5),
    effects: { popGrowth: 0.25, foodYield: 0.2, unrest: -5, health: 0.5 },
  });
  favorOfSettlements(env, [s], 5);
  effect(env, 'blessing', s.x, s.y, 3);
  return ok();
}

function bountifulHarvest(env: Env, use: PowerUse) {
  const { world } = env;
  const list = settlementsNear(env, use.x, use.y, use.radius);
  for (const s of list) {
    addMod(s.mods, {
      id: 'bountiful_harvest',
      label: 'Bountiful Harvest',
      untilTick: world.tick + years(1),
      effects: { foodYield: 0.5 },
    });
  }
  forEachInRadius(world, use.x, use.y, use.radius, (_x, _y, i) => {
    if (world.fertility[i] > 0) world.fertility[i] = Math.min(255, world.fertility[i] + 30);
  });
  markDirtyRect(world, use.x - use.radius, use.y - use.radius, use.x + use.radius, use.y + use.radius);
  favorOfSettlements(env, list, 4);
  effect(env, 'blessing', use.x, use.y, use.radius);
  return ok();
}

function heal(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  if (!s.plague) return fail('There is no plague to cure here');
  s.plague = null;
  addMod(s.mods, {
    id: 'divine_healing',
    label: 'Divine Healing',
    untilTick: env.world.tick + years(2),
    effects: { health: 1 },
  });
  favorOfSettlements(env, [s], 7);
  effect(env, 'blessing', s.x, s.y, 3);
  return ok();
}

function inspiration(env: Env, use: PowerUse) {
  const c = characterFor(env, use);
  if (!c) return fail('No living ruler or person to inspire');
  const { characters } = env.api;
  characters.addTrait(c.id, 'genius');
  characters.addModifier(c.id, {
    id: 'divine_inspiration',
    label: 'Gift of Genius',
    untilTick: Infinity,
    effects: { learning: 3, stewardship: 2, diplomacy: 2, prestige: 25 },
  });
  characters.addBio(c.id, 'Was touched by divine inspiration, and the world seemed clear.');
  favorOfReligions(env, [c.religionId], 5);
  const s = settlementFor(env, use);
  effect(env, 'blessing', s?.x ?? use.x, s?.y ?? use.y, 2);
  return ok();
}

function anoint(env: Env, use: PowerUse) {
  const realm = realmFor(env, use);
  const c = characterFor(env, use);
  if (!realm || !c) return fail('No ruler to anoint here');
  const { characters } = env.api;
  characters.addTrait(c.id, 'blessed');
  characters.addModifier(c.id, {
    id: 'anointed',
    label: 'Anointed by the Gods',
    untilTick: Infinity,
    effects: { piety: 20, prestige: 50 },
  });
  characters.addBio(c.id, 'Was anointed by the divine, and the people knelt.');
  addMod(realm.mods, {
    id: 'divine_anointing',
    label: 'Divinely Anointed Ruler',
    untilTick: env.world.tick + years(20),
    effects: { legitimacy: 20, stability: 8, prestige: 50 },
  });
  favorOfReligions(env, [c.religionId, realm.religionId], 8);
  const cap = env.world.settlements.get(realm.capitalId);
  effect(env, 'blessing', cap?.x ?? use.x, cap?.y ?? use.y, 3);
  return ok();
}

function goldenAge(env: Env, use: PowerUse) {
  const realm = realmFor(env, use);
  if (!realm) return fail('No realm here');
  addMod(realm.mods, {
    id: 'golden_age',
    label: 'Golden Age',
    untilTick: env.world.tick + years(20),
    effects: { taxIncome: 0.25, techSpeed: 0.25, stability: 10, popGrowth: 0.15 },
  });
  const list = realm.settlementIds.map((id) => env.world.settlements.get(id)).filter((s): s is NonNullable<typeof s> => !!s);
  favorOfSettlements(env, list, 15);
  favorOfReligions(env, [realm.religionId], 5);
  const cap = env.world.settlements.get(realm.capitalId) ?? list[0];
  env.ctx.chronicle({
    category: 'divine',
    importance: 3,
    text: `A golden age dawns upon ${realmName(env, realm)}.`,
    x: cap?.x,
    y: cap?.y,
    refs: [{ type: 'realm', id: realm.id }],
  });
  effect(env, 'blessing', cap?.x ?? use.x, cap?.y ?? use.y, 6);
  return ok();
}

function sanctify(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  const rid = dominant(s.religions);
  const rel = env.world.religions.get(rid);
  if (!rel) return fail('This settlement has no faith to sanctify');
  if (s.isHolySiteOf.includes(rid) && rel.holySites.includes(s.id)) return fail('Already a holy site');
  env.api.society.build(s.id, Structure.HolySite);
  if (!rel.holySites.includes(s.id)) rel.holySites.push(s.id);
  if (!s.isHolySiteOf.includes(rid)) s.isHolySiteOf.push(rid);
  favorOfReligions(env, [rid], 12);
  env.ctx.chronicle({
    category: 'religion',
    importance: 2,
    text: `${s.name} is sanctified by the heavens as a holy site of the ${rel.name} faith.`,
    x: s.x,
    y: s.y,
    refs: [{ type: 'settlement', id: s.id }, { type: 'religion', id: rid }],
  });
  effect(env, 'blessing', s.x, s.y, 4);
  return ok();
}

function enlighten(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  addMod(s.mods, {
    id: 'divine_enlightenment',
    label: 'Enlightenment',
    untilTick: env.world.tick + years(25),
    effects: { techSpeed: 0.5 },
  });
  env.api.society.build(s.id, Structure.Library);
  favorOfSettlements(env, [s], 4);
  effect(env, 'levelup', s.x, s.y, 3);
  return ok();
}

/** Divine power needed to open the next age: dearer the further a people has already come. */
export const NEW_AGE_COST = 150;
export const NEW_AGE_COST_PER_ERA = 25;

function newAgeCost(env: Env, use: PowerUse): number {
  const s = settlementFor(env, use);
  const era = s ? (env.world.cultures.get(dominant(s.cultures))?.era ?? 0) : 0;
  return NEW_AGE_COST + NEW_AGE_COST_PER_ERA * era;
}

function newAge(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  const culture = env.world.cultures.get(dominant(s.cultures));
  if (!culture || culture.extinctTick !== null) return fail('No living people here to inspire');
  const { culture: cultures } = env.api;
  if (culture.era >= MAX_ERA) return fail(`The ${culture.name} already stand at the summit of the ages`);
  const before = culture.era;
  cultures.advanceToEra(culture.id, before + 1); // chronicles the leap
  if (culture.era === before) return fail('The vision fades: nothing changes');
  favorOfSettlements(env, [s], 8);
  effect(env, 'levelup', s.x, s.y, 5);
  effect(env, 'blessing', s.x, s.y, 5);
  return ok(`The ${culture.name} enter the ${cultures.eraName(culture.era)}`);
}

export const blessPowers: Impl[] = [
  { def: def('bless_settlement', 'Bless Settlement', 'bless', '✨', 'Faster growth, richer harvests, less unrest and better health for years.', 25, 'entity'), karma: 'miracle', run: blessSettlement },
  { def: def('bountiful_harvest', 'Bountiful Harvest', 'bless', '🌽', 'A year of abundant yields and richer soil across an area.', 60, 'point', 6, 3, 12), karma: 'miracle', run: bountifulHarvest },
  { def: def('heal', 'Heal', 'bless', '💚', 'Cure a plague in a settlement.', 15, 'entity'), karma: 'miracle', run: heal },
  { def: def('divine_inspiration', 'Gift of Genius', 'bless', '💡', 'Make a ruler a genius.', 40, 'entity'), karma: 'miracle', run: inspiration },
  { def: def('anoint', 'Anoint Ruler', 'bless', '👑', 'Mark a ruler as blessed: legitimacy, stability and prestige.', 90, 'entity'), karma: 'miracle', run: anoint },
  { def: def('golden_age', 'Golden Age', 'bless', '🌟', 'Two decades of wealth, learning and stability for a whole realm.', 250, 'entity'), karma: 'miracle', run: goldenAge },
  { def: def('sanctify', 'Sanctify', 'bless', '⛪', 'Make a settlement a holy site of its faith.', 120, 'entity'), karma: 'miracle', run: sanctify },
  { def: def('enlighten', 'Enlighten', 'bless', '📚', 'Faster learning for a generation and a new library.', 90, 'entity'), karma: 'miracle', run: enlighten },
  { def: def('dawn_of_ages', 'Divine Inspiration', 'bless', '🌅', "Carry the people of a settlement into the next age, with all its inventions. Costs 150, plus 25 for each age already passed.", NEW_AGE_COST, 'entity'), karma: 'miracle', cost: newAgeCost, run: newAge },
];

// Wrath: disasters and smiting.

import type { PowerUse } from '../core/api';
import { Biome, MAX_HEIGHT } from '../core/constants';
import { forEachInRadius, inBounds, isCoastal, isWater, markDirty, markDirtyRect } from '../core/grid';
import type { Settlement } from '../core/types';
import { addMod, clamp, years } from '../core/util';
import {
  armiesNear, characterFor, def, effect, fail, favorOfReligions, favorOfSettlements, HeightEdit, ok, pulse,
  realmFor, realmName, settlementFor, settlementsNear, type Env, type Impl,
} from './shared';

const FLAMMABLE = new Set<number>([
  Biome.Grassland, Biome.Forest, Biome.Rainforest, Biome.Savanna, Biome.Steppe, Biome.Taiga, Biome.Swamp,
]);

function disaster(env: Env, kind: string, x: number, y: number, radius: number): void {
  env.ctx.events.emit('disaster', { kind, x, y, radius });
}

function lightning(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  const x = clamp(use.x, 0, world.width - 1);
  const y = clamp(use.y, 0, world.height_ - 1);
  if (use.ref?.type === 'character') {
    const c = characterFor(env, use);
    if (c) {
      env.api.characters.kill(c.id, 'divine');
      favorOfReligions(env, [c.religionId], -8);
    }
  }
  for (const a of armiesNear(env, x, y, 1.5)) {
    api.military.damageArmy(a.id, Math.max(5, Math.ceil(a.soldiers * 0.25)), 'lightning');
  }
  const s = use.ref?.type === 'settlement' ? world.settlements.get(use.ref.id) ?? null : api.society.settlementAt(x, y) ?? null;
  if (s) {
    const n = Math.max(1, Math.min(rng.int(2, 8), Math.floor(s.pop / 4)));
    api.society.applyPopLoss(s.id, n, 'lightning');
    favorOfSettlements(env, [s], -6);
  }
  api.society.damageArea(x, y, 1.5, 0.25, 'lightning');
  const i = y * world.width + x;
  if (!isWater(world, i)) {
    world.fire[i] = Math.max(world.fire[i], 140);
    markDirty(world, x, y);
  }
  effect(env, 'lightning', x, y, 1);
  return ok();
}

function fire(env: Env, use: PowerUse) {
  const { world, rng } = env;
  let n = 0;
  forEachInRadius(world, use.x, use.y, use.radius, (x, y, i, d) => {
    if (isWater(world, i)) return;
    const burnable = world.flora[i] > 0 || FLAMMABLE.has(world.biome[i]) || world.structure[i] !== 0;
    if (!burnable || !rng.chance(0.55 - 0.3 * (d / (use.radius + 1)))) return;
    world.fire[i] = Math.max(world.fire[i], rng.int(110, 200));
    markDirty(world, x, y);
    n++;
  });
  if (pulse(env, 5)) effect(env, 'fire', use.x, use.y, use.radius);
  return ok();
}

function meteor(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const r = use.radius;
  const cx = use.x;
  const cy = use.y;
  effect(env, 'meteor', cx, cy, r);

  const edit = new HeightEdit(env);
  forEachInRadius(world, cx, cy, r + 2.5, (_x, _y, i, d) => {
    const h = world.height[i];
    if (d <= r) {
      const t = 1 - d / r;
      edit.set(i, h - (Math.round(10 * Math.pow(t, 1.2)) + (d <= 1 ? 2 : 0)));
    } else {
      edit.set(i, h + Math.max(1, Math.round(2 * (1 - (d - r) / 2.5))));
    }
  });
  edit.commit();
  // scorch and burn after reclassify so worldgen cannot overwrite it
  forEachInRadius(world, cx, cy, r * 1.7, (x, y, i, d) => {
    if (isWater(world, i)) return;
    if (d <= r * 0.7) {
      world.biome[i] = Biome.Wasteland;
      world.flora[i] = 0;
      world.fertility[i] = Math.min(world.fertility[i], 10);
      edit.touchTile(x, y);
    } else if (rng.chance(0.35)) {
      world.fire[i] = rng.int(100, 200);
      edit.touchTile(x, y);
    }
  });
  edit.dirty();

  // devastation, strongest at ground zero
  api.society.damageArea(cx, cy, r * 0.5, 1, 'meteor');
  api.society.damageArea(cx, cy, r, 0.7, 'meteor');
  api.society.damageArea(cx, cy, r * 1.8, 0.35, 'meteor');
  for (const a of armiesNear(env, cx, cy, r * 1.6)) {
    api.military.damageArmy(a.id, Math.max(1, Math.ceil(a.soldiers * clamp(1.1 - a.d / (r * 1.6), 0.1, 1))), 'meteor');
  }

  const hit = settlementsNear(env, cx, cy, r * 1.8);
  favorOfSettlements(env, hit, -15);
  const big = hit.some((s) => s.tier >= 2);
  const nearest = nearestOf(hit, cx, cy);
  env.ctx.chronicle({
    category: 'disaster',
    importance: big ? 3 : 2,
    text: nearest ? `A star falls upon ${nearest.name}.` : 'A star falls from the heavens and scars the land.',
    x: cx,
    y: cy,
    refs: nearest ? [{ type: 'settlement', id: nearest.id }] : undefined,
  });
  disaster(env, 'meteor', cx, cy, r);
  return ok();
}

function nearestOf(list: Settlement[], x: number, y: number): Settlement | null {
  let best: Settlement | null = null;
  let bd = Infinity;
  for (const s of list) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

function earthquake(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const r = use.radius;
  effect(env, 'earthquake', use.x, use.y, r);
  const edit = new HeightEdit(env);
  forEachInRadius(world, use.x, use.y, r, (_x, _y, i) => {
    if (rng.chance(0.5)) edit.set(i, world.height[i] + (rng.chance(0.5) ? 2 : -2));
  });
  edit.commit();
  api.society.damageArea(use.x, use.y, r, 0.3, 'earthquake');
  api.society.damageArea(use.x, use.y, r * 0.4, 0.5, 'earthquake');
  const hit = settlementsNear(env, use.x, use.y, r);
  favorOfSettlements(env, hit, -10);
  if (hit.length) {
    const n = nearestOf(hit, use.x, use.y)!;
    env.ctx.chronicle({
      category: 'disaster',
      importance: 2,
      text: `The earth shakes and cracks around ${n.name}.`,
      x: use.x,
      y: use.y,
      refs: [{ type: 'settlement', id: n.id }],
    });
  }
  disaster(env, 'earthquake', use.x, use.y, r);
  return ok();
}

function volcano(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const r = use.radius;
  const h0 = world.height[use.y * world.width + use.x];
  const peak = Math.min(MAX_HEIGHT, h0 + 38);
  effect(env, 'eruption', use.x, use.y, r * 2);
  const edit = new HeightEdit(env);
  forEachInRadius(world, use.x, use.y, r, (_x, _y, i, d) => {
    const t = 1 - d / (r + 0.5);
    let nh = world.height[i] + (peak - world.height[i]) * t;
    if (d < 1.5) nh = peak - 5;
    edit.set(i, Math.max(world.height[i], nh));
  });
  edit.commit();
  forEachInRadius(world, use.x, use.y, r * 1.6, (x, y, i, d) => {
    if (isWater(world, i)) return;
    if (d <= r * 1.2) {
      world.biome[i] = Biome.Wasteland;
      world.flora[i] = 0;
      world.fertility[i] = Math.min(world.fertility[i], 10);
      edit.touchTile(x, y);
    } else if (rng.chance(0.4)) {
      world.fire[i] = rng.int(100, 220);
      edit.touchTile(x, y);
    }
  });
  edit.dirty();
  api.society.damageArea(use.x, use.y, r * 1.2, 0.9, 'volcano');
  api.society.damageArea(use.x, use.y, r * 2.2, 0.5, 'volcano');
  for (const a of armiesNear(env, use.x, use.y, r * 2)) {
    api.military.damageArmy(a.id, Math.max(1, Math.ceil(a.soldiers * 0.6)), 'volcano');
  }
  const hit = settlementsNear(env, use.x, use.y, r * 2.2);
  favorOfSettlements(env, hit, -20);
  const n = nearestOf(hit, use.x, use.y);
  env.ctx.chronicle({
    category: 'disaster',
    importance: 3,
    text: n ? `A volcano bursts from the earth near ${n.name}.` : 'A volcano bursts from the earth, spewing fire and ash.',
    x: use.x,
    y: use.y,
    refs: n ? [{ type: 'settlement', id: n.id }] : undefined,
  });
  disaster(env, 'eruption', use.x, use.y, r * 2);
  return ok();
}

function nuke(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const r = use.radius;
  const cx = use.x;
  const cy = use.y;
  effect(env, 'nuke', cx, cy, r);

  // who is under it (noted first: the blast may wipe settlements off the map)
  const hit = settlementsNear(env, cx, cy, r * 2).map((s) => ({ id: s.id, d: Math.hypot(s.x - cx, s.y - cy), tier: s.tier }));
  const target = nearestOf(settlementsNear(env, cx, cy, r), cx, cy);
  const targetName = target?.name;
  const targetId = target?.id;
  favorOfSettlements(env, settlementsNear(env, cx, cy, r * 2), -30);

  // a shallow crater with a low rim
  const core = r * 0.45;
  const edit = new HeightEdit(env);
  forEachInRadius(world, cx, cy, core + 1.5, (_x, _y, i, d) => {
    const h = world.height[i];
    edit.set(i, d <= core ? h - Math.max(1, Math.round(5 * (1 - d / core))) : h + 1);
  });
  edit.commit();
  // glassed ground inside, firestorm around it (after reclassify so worldgen cannot overwrite it)
  forEachInRadius(world, cx, cy, r * 1.5, (x, y, i, d) => {
    if (isWater(world, i)) return;
    if (d <= r * 0.8) {
      world.biome[i] = Biome.Wasteland;
      world.flora[i] = 0;
      world.fertility[i] = Math.min(world.fertility[i], 5);
      world.moisture[i] = Math.min(world.moisture[i], 120); // poisoned: stays barren for a long while
    } else {
      world.fertility[i] = Math.round(world.fertility[i] * 0.6);
      if (rng.chance(0.45)) world.fire[i] = rng.int(120, 230);
    }
    edit.touchTile(x, y);
  });
  edit.dirty();

  // blast: total at ground zero, falling off outwards
  api.society.damageArea(cx, cy, r * 0.6, 1, 'nuke');
  api.society.damageArea(cx, cy, r, 0.85, 'nuke');
  api.society.damageArea(cx, cy, r * 1.6, 0.4, 'nuke');
  for (const h of hit) {
    const s = world.settlements.get(h.id);
    const frac = clamp(0.95 - (0.7 * h.d) / r, 0, 0.9);
    if (s && frac > 0.05) api.society.applyPopLoss(s.id, Math.ceil(s.pop * frac), 'nuke');
  }
  for (const a of armiesNear(env, cx, cy, r * 1.5)) {
    api.military.damageArmy(a.id, Math.max(1, Math.ceil(a.soldiers * clamp(1.15 - a.d / r, 0.15, 1))), 'nuke');
  }
  // courts sitting at ground zero rarely survive
  for (const realm of world.realms.values()) {
    if (realm.destroyedTick !== null || realm.rulerId === null) continue;
    const cap = hit.find((h) => h.id === realm.capitalId);
    if (cap && cap.d <= r * 0.5 && rng.chance(0.7)) api.characters.kill(realm.rulerId, 'divine');
  }
  // fallout over the survivors
  const until = world.tick + years(12);
  for (const h of hit) {
    const s = world.settlements.get(h.id);
    if (s) addMod(s.mods, { id: 'fallout', label: 'Fallout', untilTick: until, effects: { popGrowth: -0.35, foodYield: -0.3, unrest: 6 } });
  }

  const survived = targetId !== undefined && world.settlements.has(targetId);
  env.ctx.chronicle({
    category: 'disaster',
    importance: targetName || hit.some((h) => h.tier >= 2) ? 3 : 2,
    text: targetName
      ? `A second sun blooms over ${targetName}; ${survived ? 'the city burns beneath a pillar of ash' : 'nothing of it remains'}.`
      : 'A second sun blooms over the wilds, and a pillar of ash climbs to the heavens.',
    x: cx,
    y: cy,
    refs: survived ? [{ type: 'settlement', id: targetId }] : undefined,
  });
  disaster(env, 'nuke', cx, cy, r * 1.5);
  return ok();
}

function flood(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const spots: [number, number][] = [];
  forEachInRadius(world, use.x, use.y, use.radius, (x, y, i) => {
    if (isWater(world, i)) return;
    if (world.river[i] > 0 || isCoastal(world, x, y)) spots.push([x, y]);
    world.moisture[i] = Math.min(255, world.moisture[i] + 40);
  });
  if (!spots.length) return fail('There is no river or coast here to flood');
  markDirtyRect(world, use.x - use.radius, use.y - use.radius, use.x + use.radius, use.y + use.radius);
  for (const [x, y] of rng.sample(spots, 8)) api.society.damageArea(x, y, 2.5, 0.6, 'flood');
  for (const [x, y] of spots) world.fire[y * world.width + x] = 0;
  env.api.worldgen.reclassify(use.x - use.radius, use.y - use.radius, use.x + use.radius, use.y + use.radius);
  const hit = settlementsNear(env, use.x, use.y, use.radius);
  favorOfSettlements(env, hit, -8);
  effect(env, 'flood', use.x, use.y, use.radius);
  disaster(env, 'flood', use.x, use.y, use.radius);
  return ok();
}

function plague(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  env.api.society.startPlague(s.id, env.rng.range(0.5, 0.9));
  favorOfSettlements(env, [s], -12);
  effect(env, 'plague', s.x, s.y, 3);
  return ok();
}

function tornado(env: Env, use: PowerUse) {
  const { world, api, rng } = env;
  if (!inBounds(world, use.x, use.y)) return fail('Out of bounds');
  const ang = rng.range(0, Math.PI * 2);
  const len = rng.int(10, 16);
  const hit = new Set<Settlement>();
  effect(env, 'tornado', use.x, use.y, use.radius);
  for (let k = 0; k <= len; k++) {
    const wob = Math.sin(k * 0.7) * 1.2;
    const px = Math.round(use.x + Math.cos(ang) * k - Math.sin(ang) * wob);
    const py = Math.round(use.y + Math.sin(ang) * k + Math.cos(ang) * wob);
    if (!inBounds(world, px, py)) break;
    api.society.damageArea(px, py, 1.6, 0.45, 'tornado');
    for (const a of armiesNear(env, px, py, 1.5)) api.military.damageArmy(a.id, Math.max(2, Math.ceil(a.soldiers * 0.1)), 'tornado');
    for (const s of settlementsNear(env, px, py, 2)) hit.add(s);
    if (k % 4 === 0 && k > 0) effect(env, 'tornado', px, py, use.radius);
  }
  favorOfSettlements(env, [...hit], -8);
  disaster(env, 'tornado', use.x, use.y, len);
  return ok();
}

function smite(env: Env, use: PowerUse) {
  const c = characterFor(env, use);
  if (!c) return fail('No living ruler or person to smite here');
  const { api, world } = env;
  const name = api.characters.fullName(c.id) || c.name;
  const realm = c.rulerOf !== null ? world.realms.get(c.rulerOf) : undefined;
  const rank = realm?.rank ?? 0;
  const cap = realm ? world.settlements.get(realm.capitalId) : undefined;
  api.characters.kill(c.id, 'divine');
  favorOfReligions(env, [c.religionId], -10);
  env.ctx.chronicle({
    category: 'divine',
    importance: rank >= 3 ? 3 : 2,
    text: `${name} is struck down by the heavens.`,
    x: cap?.x ?? use.x,
    y: cap?.y ?? use.y,
    refs: [{ type: 'character', id: c.id }],
  });
  effect(env, 'lightning', cap?.x ?? use.x, cap?.y ?? use.y, 1);
  return ok();
}

function curse(env: Env, use: PowerUse) {
  const { world } = env;
  const until = world.tick + years(3);
  if (use.ref?.type === 'realm') {
    const realm = realmFor(env, use);
    if (!realm) return fail('No such realm');
    addMod(realm.mods, {
      id: 'divine_curse',
      label: 'Cursed by the Gods',
      untilTick: until,
      effects: { stability: -15, legitimacy: -10 },
    });
    const list: Settlement[] = [];
    for (const id of realm.settlementIds) {
      const s = world.settlements.get(id);
      if (!s) continue;
      list.push(s);
      addMod(s.mods, { id: 'divine_curse', label: 'Divine Curse', untilTick: until, effects: { popGrowth: -0.3, unrest: 6, foodYield: -0.25 } });
    }
    favorOfSettlements(env, list, -12);
    const cap = world.settlements.get(realm.capitalId) ?? list[0];
    effect(env, 'curse', cap?.x ?? use.x, cap?.y ?? use.y, 5);
    return ok();
  }
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  addMod(s.mods, { id: 'divine_curse', label: 'Divine Curse', untilTick: until, effects: { popGrowth: -0.3, unrest: 6, foodYield: -0.25 } });
  favorOfSettlements(env, [s], -12);
  effect(env, 'curse', s.x, s.y, 3);
  return ok();
}

function famine(env: Env, use: PowerUse) {
  const { world } = env;
  const list = settlementsNear(env, use.x, use.y, use.radius);
  if (!list.length) return fail('No settlements in the area to starve');
  for (const s of list) {
    s.food = 0;
    addMod(s.mods, { id: 'divine_famine', label: 'Famine', untilTick: world.tick + years(2), effects: { foodYield: -0.4, unrest: 4 } });
  }
  favorOfSettlements(env, list, -12);
  const n = nearestOf(list, use.x, use.y)!;
  env.ctx.chronicle({
    category: 'disaster',
    importance: 2,
    text: `Famine grips the lands around ${n.name}.`,
    x: n.x,
    y: n.y,
    refs: [{ type: 'settlement', id: n.id }],
  });
  effect(env, 'curse', use.x, use.y, use.radius);
  disaster(env, 'famine', use.x, use.y, use.radius);
  return ok();
}

export const wrathPowers: Impl[] = [
  { def: def('lightning', 'Lightning', 'wrath', '⚡', 'Strike a point: a few die, fires start, armies and people are smitten.', 15, 'point'), karma: 'wrath', run: lightning },
  { def: def('fire', 'Fire', 'wrath', '🔥', 'Set forests, grass and thatch ablaze.', 2, 'brush', 3, 1, 8), karma: 'wrath', run: fire },
  { def: def('meteor', 'Meteor', 'wrath', '☄️', 'A star falls: crater, flames, ruin.', 250, 'point', 4, 2, 8), karma: 'wrath', run: meteor },
  { def: def('earthquake', 'Earthquake', 'wrath', '🌋', 'Shake the ground and topple buildings across a wide area.', 180, 'point', 10, 6, 18), karma: 'wrath', run: earthquake },
  { def: def('volcano', 'Volcano', 'wrath', '🗻', 'Raise a smouldering volcano from the earth.', 450, 'point', 5, 3, 8), karma: 'wrath', run: volcano },
  { def: def('nuke', 'Nuke', 'wrath', '☢️', 'Unmake a region in atomic fire: cities levelled, armies vaporised and the land poisoned for years.', 700, 'point', 6, 4, 10), karma: 'wrath', run: nuke },
  { def: def('flood', 'Flood', 'wrath', '🌊', 'Rivers and seas burst their banks and sweep away what stands near them.', 140, 'point', 10, 5, 16), karma: 'wrath', run: flood },
  { def: def('plague', 'Plague', 'wrath', '☠️', 'Sicken a settlement with an epidemic that may spread.', 100, 'entity'), karma: 'wrath', run: plague },
  { def: def('tornado', 'Tornado', 'wrath', '🌪️', 'Unleash a whirlwind that tears along a random track.', 90, 'point', 3, 2, 5), karma: 'wrath', run: tornado },
  { def: def('smite', 'Smite', 'wrath', '👁️', 'Strike down a ruler (or the character you chose).', 110, 'entity'), karma: 'wrath', run: smite },
  {
    def: def('curse', 'Curse', 'wrath', '👿', 'Blight a settlement with ill fortune (a whole realm costs triple).', 60, 'entity'),
    karma: 'wrath',
    cost: (_env, use) => (use.ref?.type === 'realm' ? 180 : 60),
    run: curse,
  },
  { def: def('famine', 'Famine', 'wrath', '🍂', 'Empty the granaries and wither yields across an area.', 100, 'point', 8, 4, 14), karma: 'wrath', run: famine },
];

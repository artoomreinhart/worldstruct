// Life powers: new peoples and colonies.

import type { PowerUse } from '../core/api';
import { inBounds, isWater } from '../core/grid';
import { dominant } from '../core/util';
import { cultureName, def, effect, fail, favorOfReligions, ok, type Env, type Impl } from './shared';

function checkFreeLand(env: Env, use: PowerUse): string | null {
  const { world } = env;
  if (!inBounds(world, use.x, use.y)) return 'Out of bounds';
  const i = use.y * world.width + use.x;
  if (isWater(world, i)) return 'Cannot settle water';
  if (world.owner[i] !== -1) return 'That land already belongs to someone';
  return null;
}

function spawnTribe(env: Env, use: PowerUse) {
  const bad = checkFreeLand(env, use);
  if (bad) return fail(bad);
  const s = env.ctx.spawnTribe(use.x, use.y);
  if (!s) return fail('No people can take root here');
  const cid = dominant(s.cultures);
  env.ctx.chronicle({
    category: 'divine',
    importance: 2,
    text: `The gods breathe life into the ${cultureName(env, cid) === 'new' ? s.name : cultureName(env, cid)} people.`,
    x: s.x,
    y: s.y,
    refs: [{ type: 'settlement', id: s.id }],
  });
  effect(env, 'founding', s.x, s.y, 3);
  favorOfReligions(env, [dominant(s.religions)], 10);
  return ok();
}

function seedColony(env: Env, use: PowerUse) {
  const bad = checkFreeLand(env, use);
  if (bad) return fail(bad);
  const near = env.api.society.nearestSettlement(use.x, use.y, 25);
  if (!near) return fail('No settlement within reach to send colonists');
  const s = env.api.society.foundSettlement({
    x: use.x,
    y: use.y,
    realmId: near.realmId,
    cultureId: dominant(near.cultures),
    religionId: dominant(near.religions),
    pop: Math.max(30, Math.min(60, Math.floor(near.pop / 8))),
  });
  if (!s) return fail('A colony cannot be founded here');
  effect(env, 'founding', s.x, s.y, 2);
  favorOfReligions(env, [dominant(near.religions)], 4);
  return ok();
}

export const lifePowers: Impl[] = [
  { def: def('spawn_tribe', 'New People', 'life', '🧑‍🤝‍🧑', 'Breathe life into a brand-new people with its own culture and faith.', 150, 'point'), karma: 'miracle', run: spawnTribe },
  { def: def('seed_colony', 'Seed Colony', 'life', '🏕️', 'Found a colony of the nearest people on free land.', 80, 'point'), karma: 'miracle', run: seedColony },
];

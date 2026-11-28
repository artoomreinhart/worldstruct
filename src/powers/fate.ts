// Fate: religion, war, revolt and the rise and fall of realms.

import type { PowerUse } from '../core/api';
import type { Id, Realm, Settlement } from '../core/types';
import { addMod, dominant, isRealmAlive, topLiege, years } from '../core/util';
import {
  def, effect, fail, favorOfReligions, favorOfSettlements, ok, realmFor, realmName, settlementFor, type Env, type Impl,
} from './shared';

function realmSettlementList(env: Env, r: Realm): Settlement[] {
  const out: Settlement[] = [];
  for (const id of r.settlementIds) {
    const s = env.world.settlements.get(id);
    if (s) out.push(s);
  }
  return out;
}

function inspireProphet(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  const parent = dominant(s.religions);
  if (parent < 0) return fail('This settlement has no faith to reform');
  const rel = env.api.religion.schism(parent, s.id);
  if (rel) {
    favorOfReligions(env, [rel.id], 15);
    env.ctx.chronicle({
      category: 'religion',
      importance: 2,
      text: `A prophet arises in ${s.name}, and the ${rel.name} faith is born.`,
      x: s.x,
      y: s.y,
      refs: [{ type: 'settlement', id: s.id }, { type: 'religion', id: rel.id }],
    });
  }
  effect(env, 'conversion', s.x, s.y, 4);
  return ok();
}

function convert(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  let rid: Id = -1;
  if (use.ref?.type === 'religion' && env.world.religions.has(use.ref.id)) rid = use.ref.id;
  else rid = env.world.realms.get(s.realmId)?.religionId ?? -1;
  if (rid < 0 || !env.world.religions.has(rid)) return fail('There is no faith to convert them to');
  env.api.religion.convertSettlement(s.id, rid, 0.5);
  favorOfReligions(env, [rid], 5);
  effect(env, 'conversion', s.x, s.y, 4);
  return ok();
}

/** Closest independent living realm to `a` that it could fight, by settlement distance. */
function nearestRival(env: Env, a: Realm): Realm | null {
  const { world, api } = env;
  const mine = realmSettlementList(env, a);
  if (!mine.length) return null;
  const best = new Map<Id, number>();
  for (const s of world.settlements.values()) {
    if (s.realmId === a.id) continue;
    let d = Infinity;
    for (const m of mine) d = Math.min(d, Math.hypot(m.x - s.x, m.y - s.y));
    if (d < (best.get(s.realmId) ?? Infinity)) best.set(s.realmId, d);
  }
  let rival: Realm | null = null;
  let rd = 80;
  for (const [rid, d] of best) {
    const r = world.realms.get(rid);
    if (!isRealmAlive(r) || r.landless || r.id === a.id) continue;
    if (topLiege(world, r.id) === topLiege(world, a.id)) continue;
    if (api.military.areAtWar(a.id, r.id)) continue;
    if (d < rd) {
      rd = d;
      rival = r;
    }
  }
  return rival;
}

function incitement(env: Env, use: PowerUse) {
  const { world, api } = env;
  const a = realmFor(env, use);
  if (!a) return fail('No realm here to stir to war');
  let b: Realm | null = null;
  if (use.ref2?.type === 'realm') b = world.realms.get(use.ref2.id) ?? null;
  else if (use.ref2?.type === 'settlement') b = world.realms.get(world.settlements.get(use.ref2.id)?.realmId ?? -1) ?? null;
  else if (use.ref2?.type === 'character') {
    const c = world.characters.get(use.ref2.id);
    b = world.realms.get((c?.rulerOf ?? c?.realmId) ?? -1) ?? null;
  } else b = nearestRival(env, a);
  if (!isRealmAlive(b)) return fail('No rival realm to turn on');
  if (b.id === a.id) return fail('A realm cannot fight itself');
  const mine = realmSettlementList(env, a);
  const theirs = realmSettlementList(env, b)
    .map((s) => ({ s, d: Math.min(...mine.map((m) => Math.hypot(m.x - s.x, m.y - s.y)), 1e9) }))
    .sort((p, q) => p.d - q.d)
    .slice(0, 2)
    .map((p) => p.s.id);
  const war = api.military.declareWar(a.id, b.id, { kind: 'divine', targetSettlementIds: theirs, claimantId: null });
  if (!war) return fail('The realms cannot be set against each other now');
  const cap = world.settlements.get(a.capitalId) ?? mine[0];
  env.ctx.chronicle({
    category: 'war',
    importance: 2,
    text: `Whispers from above drive ${realmName(env, a)} to war with ${realmName(env, b)}.`,
    x: cap?.x ?? use.x,
    y: cap?.y ?? use.y,
    refs: [{ type: 'realm', id: a.id }, { type: 'realm', id: b.id }, { type: 'war', id: war.id }],
  });
  effect(env, 'battle', cap?.x ?? use.x, cap?.y ?? use.y, 4);
  favorOfReligions(env, [a.religionId], -6);
  return ok();
}

function forcePeace(env: Env, use: PowerUse) {
  const a = realmFor(env, use);
  if (!a) return fail('No realm here');
  const wars = env.api.military.warsOf(a.id) ?? [];
  if (!wars.length) return fail('This realm is not at war');
  for (const w of [...wars]) env.api.military.endWar(w.id, 'white_peace');
  const cap = env.world.settlements.get(a.capitalId);
  env.ctx.chronicle({
    category: 'war',
    importance: 2,
    text: `The heavens command peace upon ${realmName(env, a)}, and the swords are lowered.`,
    x: cap?.x ?? use.x,
    y: cap?.y ?? use.y,
    refs: [{ type: 'realm', id: a.id }],
  });
  favorOfReligions(env, [a.religionId], 6);
  effect(env, 'blessing', cap?.x ?? use.x, cap?.y ?? use.y, 5);
  return ok();
}

function incite(env: Env, use: PowerUse) {
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  const realm = env.world.realms.get(s.realmId);
  if (!realm) return fail('This settlement has no overlord to rise against');
  let kind = 'peasant';
  if (dominant(s.religions) >= 0 && dominant(s.religions) !== realm.religionId) kind = 'religious';
  else if (dominant(s.cultures) >= 0 && dominant(s.cultures) !== realm.cultureId) kind = 'cultural';
  const rebels = env.api.politics.triggerRevolt(s.id, kind);
  if (!rebels) return fail('The people refuse to rise');
  favorOfSettlements(env, [s], -5);
  effect(env, 'battle', s.x, s.y, 3);
  return ok();
}

function mandate(env: Env, use: PowerUse) {
  const r = realmFor(env, use);
  if (!r) return fail('No realm here');
  addMod(r.mods, {
    id: 'divine_mandate',
    label: 'Mandate of Heaven',
    untilTick: env.world.tick + years(10),
    effects: { legitimacy: 20, stability: 10 },
  });
  favorOfReligions(env, [r.religionId], 6);
  const cap = env.world.settlements.get(r.capitalId);
  effect(env, 'blessing', cap?.x ?? use.x, cap?.y ?? use.y, 4);
  return ok();
}

function discord(env: Env, use: PowerUse) {
  const r = realmFor(env, use);
  if (!r) return fail('No realm here');
  addMod(r.mods, {
    id: 'sow_discord',
    label: 'Divine Discord',
    untilTick: env.world.tick + years(5),
    effects: { stability: -12, legitimacy: -12 },
  });
  for (const vid of r.vassalIds) {
    if (env.world.realms.has(vid)) env.api.politics.addOpinion(vid, r.id, -25);
  }
  favorOfReligions(env, [r.religionId], -5);
  const cap = env.world.settlements.get(r.capitalId);
  effect(env, 'curse', cap?.x ?? use.x, cap?.y ?? use.y, 4);
  return ok();
}

function crownChampion(env: Env, use: PowerUse) {
  const { world, api } = env;
  const s = settlementFor(env, use);
  if (!s) return fail('No settlement here');
  const old = world.realms.get(s.realmId);
  if (!old) return fail('This settlement has no realm to break from');
  if (old.settlementIds.length < 2) return fail('It is already independent');
  const oldName = realmName(env, old);
  const realm = api.politics.createRealm({ cultureId: dominant(s.cultures), religionId: dominant(s.religions) });
  if (!realm) return fail('No new realm could be raised');
  api.politics.transferSettlement(s.id, realm.id, 'divine');
  env.ctx.chronicle({
    category: 'politics',
    importance: 2,
    text: `${s.name} is raised up by the gods and breaks free of ${oldName}.`,
    x: s.x,
    y: s.y,
    refs: [{ type: 'settlement', id: s.id }, { type: 'realm', id: realm.id }],
  });
  favorOfSettlements(env, [s], 6);
  effect(env, 'blessing', s.x, s.y, 4);
  return ok();
}

export const fatePowers: Impl[] = [
  { def: def('inspire_prophet', 'Inspire Prophet', 'fate', '📜', 'A prophet rises and a new faith splits from the local one.', 150, 'entity'), karma: 'miracle', run: inspireProphet },
  { def: def('convert', 'Convert', 'fate', '🕯️', 'Turn half a settlement to its realm\'s faith (or a chosen faith).', 70, 'entity'), karma: 'miracle', run: convert },
  { def: def('incite_war', 'Incite War', 'fate', '⚔️', 'Drive a realm to attack its nearest neighbour (or a chosen one).', 160, 'entity'), karma: 'wrath', run: incitement },
  { def: def('force_peace', 'Force Peace', 'fate', '🕊️', 'End every war a realm is fighting.', 80, 'entity'), karma: 'miracle', run: forcePeace },
  { def: def('incite_revolt', 'Incite Revolt', 'fate', '✊', 'The people of a settlement rise against their rulers.', 100, 'entity'), karma: 'wrath', run: incite },
  { def: def('divine_mandate', 'Divine Mandate', 'fate', '📯', 'A decade of legitimacy and stability for a realm.', 120, 'entity'), karma: 'miracle', run: mandate },
  { def: def('sow_discord', 'Sow Discord', 'fate', '🐍', 'Poison a realm with distrust: lower stability, angry vassals.', 70, 'entity'), karma: 'wrath', run: discord },
  { def: def('crown_champion', 'Crown Champion', 'fate', '🏴', 'Free a settlement as the seat of a brand-new realm.', 220, 'entity'), karma: 'miracle', run: crownChampion },
];

// Declaring wars and answering diplomatic queries about them.

import type { CasusBelli, Id, Realm, War } from '../core/types';
import { isRealmAlive, realmTree, topLiege } from '../core/util';
import { levyRealm, MAX_ARMIES_PER_REALM, realmArmies, realmBaseQuality } from './armies';
import {
  activeWar,
  adj,
  fullName,
  num,
  ordinal,
  realmName,
  sideIn,
  wext,
  type Mil,
} from './mil';
import { agePower, realmAge } from './tech';

const TRUCE_EXEMPT = new Set(['divine', 'revolt', 'independence', 'civil_war']);
const TREE_EXEMPT = new Set(['independence', 'civil_war', 'revolt']);

export function warsOf(m: Mil, realmId: Id): War[] {
  const r = m.world.realms.get(realmId);
  const out: War[] = [];
  if (!r) return out;
  for (const wid of r.warIds) {
    const w = activeWar(m.world, wid);
    if (w) out.push(w);
  }
  return out;
}

export function sideOf(m: Mil, warId: Id, realmId: Id): 'attacker' | 'defender' | null {
  const w = m.world.wars.get(warId);
  return w ? sideIn(w, realmId) : null;
}

export function areAtWar(m: Mil, aId: Id, bId: Id): boolean {
  if (aId === bId) return false;
  const { world } = m;
  const ta = topLiege(world, aId);
  const tb = topLiege(world, bId);
  const ids = new Set<Id>();
  for (const rid of [aId, ta]) for (const w of world.realms.get(rid)?.warIds ?? []) ids.add(w);
  for (const wid of ids) {
    const war = activeWar(world, wid);
    if (!war) continue;
    const sa = sideIn(war, aId) ?? sideIn(war, ta);
    const sb = sideIn(war, bId) ?? sideIn(war, tb);
    if (sa && sb && sa !== sb) return true;
  }
  return false;
}

function pairKey(a: Id, b: Id): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function warName(m: Mil, att: Realm, def: Realm, cb: CasusBelli): string {
  const { world } = m;
  let prior = 0;
  const key = pairKey(att.id, def.id);
  for (const w of world.wars.values()) if (pairKey(w.attackerId, w.defenderId) === key) prior++;
  const pre = prior > 0 ? `${ordinal(prior + 1)} ` : '';
  const A = adj(att.name);
  const D = adj(def.name);
  const target = cb.targetSettlementIds.length === 1 ? world.settlements.get(cb.targetSettlementIds[0]) : undefined;
  const firstTarget = world.settlements.get(cb.targetSettlementIds[0] ?? -1);
  let name: string;
  switch (cb.kind) {
    case 'conquest':
      name = target ? `${A} Conquest of ${target.name}` : `${A}–${D} War`;
      break;
    case 'claim':
      name = target ? `${A} Claim on ${target.name}` : `${A}–${D} War`;
      break;
    case 'raid':
      name = `${A} Raid on ${def.name || 'the Borderlands'}`;
      break;
    case 'subjugation':
      name = `${A} Subjugation of ${def.name || 'the Neighbours'}`;
      break;
    case 'holy_war': {
      const rel = world.religions.get(att.religionId);
      name = `Holy War of the ${rel?.adherent || att.name} against ${def.name || 'the Unbelievers'}`;
      break;
    }
    case 'independence':
      name = `${A} War of Independence`;
      break;
    case 'revolt':
      name = `Revolt of ${firstTarget?.name ?? (att.name || def.name)}`;
      break;
    case 'civil_war':
      name = `War of the ${D} Succession`;
      break;
    default:
      name = `${A}–${D} War`;
  }
  return pre + name;
}

export function declareWar(m: Mil, attackerId: Id, defenderId: Id, cb: CasusBelli): War | null {
  const { world, ctx } = m;
  const { politics } = ctx.api;
  const t = world.tick;
  const att = world.realms.get(attackerId);
  const def = world.realms.get(defenderId);
  if (!isRealmAlive(att) || !isRealmAlive(def) || att.id === def.id) return null;
  if (areAtWar(m, att.id, def.id)) return null;
  if (!TRUCE_EXEMPT.has(cb.kind)) {
    const r1 = politics.relation(att.id, def.id);
    const r2 = politics.relation(def.id, att.id);
    if (num(r1?.truceUntil) > t || num(r2?.truceUntil) > t) return null;
  }
  if (!TREE_EXEMPT.has(cb.kind)) {
    if (realmTree(world, att.id).some((r) => r.id === def.id)) return null;
    if (realmTree(world, def.id).some((r) => r.id === att.id)) return null;
  }

  // ---- sides ----
  const attackers: Id[] = [];
  const defenders: Id[] = [];
  const addTree = (list: Id[], other: Id[], rootId: Id): void => {
    for (const r of realmTree(world, rootId)) {
      if (!list.includes(r.id) && !other.includes(r.id)) list.push(r.id);
    }
  };
  addTree(attackers, [], att.id);
  addTree(defenders, attackers, def.id);
  const alliesD = (politics.alliesOf(def.id) ?? []) as Id[];
  const alliesA = (politics.alliesOf(att.id) ?? []) as Id[];
  const usable = (id: Id): Realm | null => {
    const r = world.realms.get(id);
    return isRealmAlive(r) && r.liegeId === null ? r : null;
  };
  for (const id of alliesD) {
    const r = usable(id);
    if (!r || attackers.includes(id) || defenders.includes(id)) continue;
    addTree(defenders, attackers, id);
  }
  for (const id of alliesA) {
    const r = usable(id);
    if (!r || defenders.includes(id) || attackers.includes(id) || alliesD.includes(id)) continue;
    addTree(attackers, defenders, id);
  }

  const cbCopy: CasusBelli = {
    kind: cb.kind,
    targetSettlementIds: cb.targetSettlementIds.filter((id) => world.settlements.has(id)),
    claimantId: cb.claimantId ?? null,
  };
  const war: War = {
    id: ctx.newId(),
    name: warName(m, att, def, cbCopy),
    startTick: t,
    endTick: null,
    attackerId: att.id,
    defenderId: def.id,
    attackers,
    defenders,
    cb: cbCopy,
    warScore: 0,
    battles: [],
    attackerCasualties: 0,
    defenderCasualties: 0,
    result: null,
  };
  world.wars.set(war.id, war);
  wext(world, war);
  for (const rid of [...attackers, ...defenders]) {
    const r = world.realms.get(rid);
    if (r && !r.warIds.includes(war.id)) r.warIds.push(war.id);
  }
  // adopt stray armies (rebels spawned before the war existed)
  for (const a of world.armies.values()) {
    if (a.warId === null && (attackers.includes(a.realmId) || defenders.includes(a.realmId))) a.warId = war.id;
  }

  // ---- opinions ----
  if (cb.kind !== 'revolt') politics.addOpinion(att.id, def.id, cb.kind === 'raid' ? -15 : -30);
  for (const rid of defenders) if (rid !== def.id) politics.addOpinion(rid, att.id, -10);

  // ---- levies ----
  for (const rid of [...attackers, ...defenders]) {
    const r = world.realms.get(rid);
    if (!r || r.destroyedTick !== null) continue;
    const room = MAX_ARMIES_PER_REALM - realmArmies(m, rid).length;
    // a crown taken by surprise by an uprising musters only a fraction of its levy at first
    if (cb.kind === 'revolt' && rid !== att.id) levyRealm(m, r, war, Math.min(1, room), 0.35);
    else if ((cb.kind === 'independence' || cb.kind === 'civil_war') && defenders.includes(rid)) levyRealm(m, r, war, Math.min(2, room), 0.5);
    else levyRealm(m, r, war, Math.min(3, room));
  }
  m.strengthCache.clear();

  // ---- announcement ----
  const A = fullName(m, att.id);
  const D = fullName(m, def.id);
  const targets = cbCopy.targetSettlementIds.map((id) => world.settlements.get(id)).filter((s) => !!s);
  let text: string;
  switch (cb.kind) {
    case 'holy_war':
      text = `${A} declares a holy war on ${D}.`;
      break;
    case 'independence':
      text = `${A} rises against its liege, ${D}, to win its independence.`;
      break;
    case 'revolt':
      text = `The people of ${targets[0]?.name ?? 'the realm'} rise in revolt against ${D}.`;
      break;
    case 'civil_war':
      text = `Civil war breaks out in ${D} over the succession.`;
      break;
    case 'raid':
      text = `${A} sends raiders against ${D}.`;
      break;
    case 'subjugation':
      text = `${A} declares war on ${D}, seeking to make it a vassal.`;
      break;
    default:
      text = targets.length > 0 ? `${A} declares war on ${D}, claiming ${targets[0]!.name}.` : `${A} declares war on ${D}.`;
  }
  // independent powers on the field (vassals do not count as separate belligerents)
  let involved = 0;
  for (const id of [...attackers, ...defenders]) if (world.realms.get(id)?.liegeId == null) involved++;
  const topRank = Math.max(att.rank, def.rank);
  let importance: 1 | 2 | 3;
  if (cb.kind === 'revolt') importance = targets.some((s) => s && (s.tier >= 3 || def.capitalId === s.id)) ? 2 : 1;
  else if (cb.kind === 'raid') importance = 1;
  else if (att.rank >= 3 && def.rank >= 3) importance = 3;
  else if (involved >= 6 && topRank >= 3) importance = 3;
  else if (cb.kind === 'independence' || cb.kind === 'civil_war') importance = def.rank >= 2 ? 2 : 1;
  else importance = topRank >= 2 && (cb.kind === 'holy_war' || cb.kind === 'claim' || cb.kind === 'conquest' || topRank >= 3) ? 2 : 1;
  const cap = world.settlements.get(def.capitalId);
  ctx.chronicle({
    category: 'war',
    importance,
    text,
    x: cap?.x,
    y: cap?.y,
    refs: [
      { type: 'war', id: war.id },
      { type: 'realm', id: att.id },
      { type: 'realm', id: def.id },
    ],
  });
  ctx.events.emit('warDeclared', { warId: war.id });
  return war;
}

/** Σ over the realm's tree: army soldiers × quality + manpower × 0.7 × expected quality. Cached ~10 days. */
export function strength(m: Mil, realmId: Id): number {
  const { world } = m;
  const t = world.tick;
  const c = m.strengthCache.get(realmId);
  if (c && t - c.t < 10) return c.v;
  const tree = realmTree(world, realmId);
  const ids = new Set<Id>(tree.map((r) => r.id));
  let v = 0;
  for (const a of world.armies.values()) if (ids.has(a.realmId)) v += a.soldiers * a.quality * agePower(realmAge(world, a.realmId));
  for (const r of tree) {
    const q = realmBaseQuality(m, r) * agePower(realmAge(world, r.id));
    let mp = 0;
    for (const sid of r.settlementIds) {
      const s = world.settlements.get(sid);
      if (s) mp += s.manpower;
    }
    v += mp * 0.7 * q;
  }
  m.strengthCache.set(realmId, { t, v });
  return v;
}

export { realmName };

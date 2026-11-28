// War score upkeep, peace decisions, and enforcing outcomes.

import type { TransferReason } from '../core/api';
import { DAYS_PER_MONTH } from '../core/constants';
import type { Id, Realm, War, WarResult } from '../core/types';
import { clamp, isRealmAlive, years } from '../core/util';
import { disbandArmy, disbandIdleLevies, ensureLeader, refreshQuality, topUpLevy } from './armies';
import {
  activeWar,
  adj,
  ax,
  num,
  realmName,
  sideIn,
  state,
  wext,
  type Mil,
} from './mil';
import { releaseSiege } from './move';
import { allTargetsHeld, exhaustion, recomputeScore, sideForce } from './score';

const MAX_ENDED_WARS = 300;

function list(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function cede(m: Mil, ids: Id[], to: Realm, reason: TransferReason): string[] {
  const names: string[] = [];
  for (const id of ids) {
    const s = m.world.settlements.get(id);
    if (!s || s.realmId === to.id) continue;
    const name = s.name;
    m.ctx.api.politics.transferSettlement(id, to.id, reason);
    names.push(name);
  }
  return names;
}

export function endWar(m: Mil, warId: Id, result: WarResult): void {
  finishWar(m, warId, result, true);
}

function finishWar(m: Mil, warId: Id, result: WarResult, enforce: boolean): void {
  const war = m.world.wars.get(warId);
  if (!war || war.endTick !== null || m.ending.has(warId)) return;
  m.ending.add(warId);
  try {
    doEnd(m, war, result, enforce);
  } finally {
    m.ending.delete(warId);
  }
}

function doEnd(m: Mil, war: War, result: WarResult, enforce: boolean): void {
  const { world, ctx } = m;
  const { politics } = ctx.api;
  const t = world.tick;
  const att = world.realms.get(war.attackerId);
  const def = world.realms.get(war.defenderId);
  const attOk = isRealmAlive(att);
  const defOk = isRealmAlive(def);
  const cb = war.cb;
  const attackersSet = new Set(war.attackers);
  const defendersSet = new Set(war.defenders);
  const notes: string[] = [];
  let annexed = false;
  let crushed: Realm | null = null;
  const attName = att?.name || 'the attacker';
  const defName = def?.name || 'the defender';

  if (enforce && attOk && defOk) {
    if (result === 'attacker') {
      switch (cb.kind) {
        case 'conquest':
        case 'claim':
        case 'holy_war':
        case 'divine': {
          const cap = cb.kind === 'holy_war' ? 5 : 3;
          const ids: Id[] = [];
          for (const id of cb.targetSettlementIds) {
            const s = world.settlements.get(id);
            if (s && defendersSet.has(s.realmId) && !ids.includes(id) && ids.length < cap) ids.push(id);
          }
          if (def.settlementIds.length <= 2) {
            annexed = true;
            for (const id of def.settlementIds) if (!ids.includes(id)) ids.push(id);
          } else {
            for (const sid in state(world).occ) {
              const o = state(world).occ[sid];
              if (o.warId !== war.id || ids.length >= cap) continue;
              const s = world.settlements.get(+sid);
              if (s && defendersSet.has(s.realmId) && attackersSet.has(o.by) && !ids.includes(+sid)) ids.push(+sid);
            }
          }
          const names = cede(m, ids, att, 'conquest');
          if (annexed) notes.push(`${defName} is annexed by ${attName}`);
          else if (names.length) notes.push(`${defName} cedes ${list(names)}`);
          else notes.push(`${defName} yields`);
          break;
        }
        case 'subjugation':
          politics.setLiege(def.id, att.id);
          politics.addOpinion(def.id, att.id, -20);
          notes.push(`${defName} becomes a vassal of ${attName}`);
          break;
        case 'independence': {
          const freed: string[] = [];
          for (const rid of war.attackers) {
            const r = world.realms.get(rid);
            if (isRealmAlive(r) && r.liegeId !== null && defendersSet.has(r.liegeId)) {
              politics.setLiege(rid, null);
              freed.push(r.name);
            }
          }
          notes.push(`${list(freed.length ? freed : [attName])} wins its independence`);
          break;
        }
        case 'civil_war':
          if (cb.claimantId !== null) {
            politics.setRuler(def.id, cb.claimantId, 'civil war');
            const c = world.characters.get(cb.claimantId);
            notes.push(`${c?.name ?? 'the claimant'} takes the throne of ${defName}`);
          } else notes.push('the rebel lords are pardoned');
          break;
        case 'revolt': {
          const ids = cb.targetSettlementIds.filter((id) => {
            const s = world.settlements.get(id);
            return !!s && defendersSet.has(s.realmId);
          });
          const names = cede(m, ids, att, 'revolt');
          if (names.length) notes.push(`the rebels win ${list(names)}`);
          else {
            notes.push('the rebels are appeased');
            if (att.landless || att.settlementIds.length === 0) crushed = att;
          }
          break;
        }
        case 'raid':
        case 'revenge': {
          const gold = clamp(Math.max(0, def.treasury) * 0.25, 0, 800);
          def.treasury -= gold;
          att.treasury += gold;
          att.prestige += cb.kind === 'revenge' ? 10 : 3;
          def.prestige -= 5;
          notes.push(gold > 0 ? `${defName} pays ${Math.round(gold)} gold` : `${attName} is avenged`);
          break;
        }
      }
      if (cb.kind !== 'raid') {
        att.prestige += 10;
        def.prestige -= 10;
      }
    } else if (result === 'defender') {
      const pay = clamp(Math.max(0, att.treasury) * 0.15, 0, 600);
      att.treasury -= pay;
      def.treasury += pay;
      att.prestige -= 10;
      def.prestige += 10;
      if (cb.kind === 'revolt' || att.landless) {
        notes.push('the rebellion is crushed');
        if (att.landless || att.settlementIds.length === 0) crushed = att;
      } else notes.push(`${attName} is forced to pay reparations`);
    }
  }

  // ---- bookkeeping ----
  war.endTick = t;
  war.result = result;
  const parts = [...war.attackers, ...war.defenders];
  const occ = state(world).occ;
  for (const sid in occ) {
    const o = occ[sid];
    if (o.warId !== war.id) continue;
    const s = world.settlements.get(+sid);
    if (s && s.occupiedBy === o.by) s.occupiedBy = null;
    delete occ[sid];
  }
  for (const rid of parts) {
    const r = world.realms.get(rid);
    if (!r) continue;
    r.warIds = r.warIds.filter((id) => id !== war.id);
  }
  for (const a of world.armies.values()) {
    if (a.warId !== war.id) continue;
    releaseSiege(m, a);
    a.state = 'idle';
    ax(a).intent = 'none';
    ax(a).nextPlan = t;
    a.warId = null;
    const r = world.realms.get(a.realmId);
    for (const wid of r?.warIds ?? []) {
      if (activeWar(world, wid)) {
        a.warId = wid;
        break;
      }
    }
  }
  for (const rid of parts) disbandIdleLevies(m, rid);
  // truces + opinions
  // repeated wars between the same pair earn ever longer truces
  let prior = 0;
  for (const w of world.wars.values()) {
    if (w.id === war.id || w.endTick === null || t - w.endTick > years(60)) continue;
    const same = (w.attackerId === war.attackerId && w.defenderId === war.defenderId) || (w.attackerId === war.defenderId && w.defenderId === war.attackerId);
    if (same) prior++;
  }
  const dur = () => years(ctx.rng.range(5, 10) + Math.min(16, prior * 4) + (result === 'white_peace' ? 2 : 0));
  const truce = (aId: Id, bId: Id, until: number): void => {
    if (aId === bId) return;
    for (const [x, y] of [[aId, bId], [bId, aId]] as const) {
      const rel = politics.relation(x, y);
      if (rel) {
        rel.truceUntil = Math.max(num(rel.truceUntil), until);
        rel.lastWarTick = t;
      }
    }
  };
  const until = t + dur();
  for (const a of war.attackers) {
    truce(a, war.defenderId, until);
  }
  for (const d of war.defenders) truce(war.attackerId, d, until);
  if (attOk && defOk) {
    if (result === 'attacker') politics.addOpinion(def.id, att.id, -15);
    else if (result === 'defender') politics.addOpinion(att.id, def.id, -15);
    else politics.addOpinion(att.id, def.id, -5);
  }
  delete state(world).wars[war.id];
  war.battles = war.battles.slice(-5);
  m.strengthCache.clear();
  ctx.events.emit('warEnded', { warId: war.id, result });

  // ---- chronicle ----
  const winner = result === 'attacker' ? attName : defName;
  const head =
    result === 'white_peace' ? `The ${war.name} ends in a white peace` : `The ${war.name} ends in victory for ${winner}`;
  const text = notes.length ? `${head}; ${notes.join(', ')}.` : `${head}.`;
  const topRank = Math.max(att?.rank ?? 0, def?.rank ?? 0);
  let powers = 0;
  for (const id of parts) if (world.realms.get(id)?.liegeId == null) powers++;
  let importance: 1 | 2 | 3;
  if (cb.kind === 'raid' || (cb.kind === 'revolt' && result !== 'attacker')) importance = 1;
  else if ((att && def && att.rank >= 3 && def.rank >= 3) || (powers >= 6 && topRank >= 3) || (annexed && def && def.rank >= 3)) importance = 3;
  else if (topRank >= 2 && ((result === 'attacker' && notes.some((n) => /cedes|annexed|vassal|wins/.test(n))) || war.attackerCasualties + war.defenderCasualties >= 150)) importance = 2;
  else importance = 1;
  const cap = def ? world.settlements.get(def.capitalId) : undefined;
  ctx.chronicle({
    category: 'war',
    importance,
    text,
    x: cap?.x,
    y: cap?.y,
    refs: [{ type: 'war', id: war.id }],
  });
  void adj;

  if (crushed && isRealmAlive(crushed)) politics.destroyRealm(crushed.id, result === 'defender' ? 'rebellion crushed' : 'rebellion appeased');
  pruneEnded(m);
}

function pruneEnded(m: Mil): void {
  const { world } = m;
  let ended = 0;
  for (const w of world.wars.values()) if (w.endTick !== null) ended++;
  if (ended <= MAX_ENDED_WARS) return;
  const arr: War[] = [];
  for (const w of world.wars.values()) if (w.endTick !== null) arr.push(w);
  arr.sort((p, q) => (p.endTick ?? 0) - (q.endTick ?? 0));
  for (let i = 0; i < ended - MAX_ENDED_WARS; i++) world.wars.delete(arr[i].id);
}

export function removeFromWars(m: Mil, realmId: Id): void {
  const { world } = m;
  const r = world.realms.get(realmId);
  const wars: War[] = [];
  for (const w of world.wars.values()) {
    if (w.endTick === null && (w.attackers.includes(realmId) || w.defenders.includes(realmId))) wars.push(w);
  }
  for (const war of wars) {
    if (m.ending.has(war.id)) continue;
    if (war.attackerId === realmId || war.defenderId === realmId) {
      finishWar(m, war.id, war.attackerId === realmId ? 'defender' : 'attacker', false);
    } else {
      war.attackers = war.attackers.filter((id) => id !== realmId);
      war.defenders = war.defenders.filter((id) => id !== realmId);
      if (r) r.warIds = r.warIds.filter((id) => id !== war.id);
    }
  }
  if (r) r.warIds = r.warIds.filter((id) => !!activeWar(world, id));
  for (const a of [...world.armies.values()]) if (a.realmId === realmId) disbandArmy(m, a.id);
  m.strengthCache.clear();
}

// ---------------------------------------------------------------------------
// Monthly
// ---------------------------------------------------------------------------

function stubborn(m: Mil, realm: Realm | undefined): number {
  if (!realm || realm.rulerId === null) return 0;
  const p = m.ctx.api.characters.personality(realm.rulerId);
  if (!p) return 0;
  return clamp(0.5 * num(p.boldness) + 0.5 * num(p.vengefulness) - 0.4 * num(p.rationality), -1, 1);
}

export function monthlyWars(m: Mil): void {
  const { world } = m;
  const t = world.tick;
  const wars: War[] = [];
  for (const w of world.wars.values()) if (w.endTick === null) wars.push(w);
  for (const war of wars) {
    if (war.endTick !== null || m.ending.has(war.id)) continue;
    const att = world.realms.get(war.attackerId);
    const def = world.realms.get(war.defenderId);
    if (!isRealmAlive(att)) {
      finishWar(m, war.id, 'defender', false);
      continue;
    }
    if (!isRealmAlive(def)) {
      finishWar(m, war.id, 'attacker', false);
      continue;
    }
    const ex = wext(world, war);
    const age = t - war.startTick;
    const months = age / DAYS_PER_MONTH;

    // occupation / drift
    let holds = 0;
    for (const sid in state(world).occ) {
      const o = state(world).occ[sid];
      if (o.warId === war.id && sideIn(war, o.by) === 'attacker') holds++;
    }
    if (months >= 3) {
      if (holds === 0) ex.drift = Math.max(-40, ex.drift - 1.5);
      else ex.drift *= 0.5;
    }
    ex.battleScore *= 0.97;
    const score = recomputeScore(m, war);
    ex.exhA = exhaustion(m, war, 'attacker');
    ex.exhD = exhaustion(m, war, 'defender');
    const fa = sideForce(m, war, 'attacker');
    const fd = sideForce(m, war, 'defender');
    ex.brokeA = age >= 60 && fa.broke ? ex.brokeA + 1 : 0;
    ex.brokeD = age >= 120 && fd.broke ? ex.brokeD + 1 : 0;
    if (allTargetsHeld(m, war)) {
      if (ex.heldSince < 0) ex.heldSince = t;
    } else ex.heldSince = -1;

    // peace decisions
    const stubA = stubborn(m, att);
    const stubD = stubborn(m, def);
    // a liege facing its own vassals tires sooner than a realm facing a foreign invader
    const civil = war.cb.kind === 'independence' || war.cb.kind === 'civil_war' ? 22 : war.cb.kind === 'revolt' ? 10 : 0;
    const thrA = clamp(85 - civil + 8 * stubD - 0.3 * Math.max(0, ex.exhD - 40), 45, 95);
    const thrD = clamp(85 + 8 * stubA - 0.3 * Math.max(0, ex.exhA - 40), 55, 95);
    let result: WarResult | null = null;
    if (score >= thrA) result = 'attacker';
    else if (score <= -thrD) result = 'defender';
    else if (ex.heldSince >= 0 && t - ex.heldSince >= 360) result = 'attacker';
    else if (ex.brokeA >= 2) result = 'defender';
    else if (ex.brokeD >= 3) result = 'attacker';
    else if (war.cb.kind === 'raid' && ex.raidDone >= 0) result = 'attacker';
    else if (war.cb.kind === 'raid' && months >= 18) result = 'white_peace';
    else if (months >= 6 && ex.exhA >= 75 && ex.exhD >= 75 && Math.abs(score) < 45) result = 'white_peace';
    else if (months >= ex.stalemateMonths) result = score > 35 ? 'attacker' : score < -35 ? 'defender' : 'white_peace';
    if (result) {
      endWar(m, war.id, result);
      continue;
    }

    // levies
    for (const rid of [...war.attackers, ...war.defenders]) {
      const r = world.realms.get(rid);
      if (r && r.destroyedTick === null) topUpLevy(m, r, war);
    }
  }
  housekeeping(m);
}

function housekeeping(m: Mil): void {
  const { world } = m;
  const t = world.tick;
  for (const a of [...world.armies.values()]) {
    if (!world.armies.has(a.id)) continue;
    const realm = world.realms.get(a.realmId);
    if (!realm || realm.destroyedTick !== null) {
      disbandArmy(m, a.id);
      continue;
    }
    let war = activeWar(world, a.warId);
    if (!war) {
      a.warId = null;
      for (const wid of realm.warIds) {
        const w = activeWar(world, wid);
        if (w) {
          a.warId = wid;
          war = w;
          break;
        }
      }
    }
    if (!war) {
      if (!a.isRebel || t - ax(a).born >= 60) disbandArmy(m, a.id);
      continue;
    }
    if (a.soldiers < 20 && a.state === 'idle') {
      disbandArmy(m, a.id);
      continue;
    }
    if (realm.treasury < 0) a.morale = Math.max(20, a.morale - 6);
    if (a.leaderId !== null) {
      const c = world.characters.get(a.leaderId);
      if (!c || c.deathTick !== null) a.leaderId = null;
    }
    if (a.leaderId === null) ensureLeader(m, a);
    else refreshQuality(m, a);
  }
  // occupation sanity
  const occ = state(world).occ;
  for (const sid in occ) {
    const o = occ[sid];
    const s = world.settlements.get(+sid);
    const w = activeWar(world, o.warId);
    const by = world.realms.get(o.by);
    if (!s || !w || !isRealmAlive(by)) {
      if (s && s.occupiedBy === o.by) s.occupiedBy = null;
      delete occ[sid];
    } else if (s.occupiedBy !== o.by) delete occ[sid];
  }
  // dangling war ids
  for (const r of world.realms.values()) {
    if (r.destroyedTick !== null || r.warIds.length === 0) continue;
    if (r.warIds.some((id) => !activeWar(world, id))) r.warIds = r.warIds.filter((id) => !!activeWar(world, id));
  }
  void realmName;
}

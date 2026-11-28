// Event handlers and yearly housekeeping (dynasty renown, memory hygiene).

import { DAYS_PER_YEAR } from '../core/constants';
import type { Character, GameEvents, Id } from '../core/types';
import { addBio, getChar, getLiving, moveToRealm, recordReign } from './core';
import { appointCouncil, courtOf, ensureHousehold, refreshHeir } from './court';
import { invalidateCourts, realmOf, st, type M } from './state';

export function onRealmCreated(m: M, e: GameEvents['realmCreated']): void {
  const realm = realmOf(m, e.realmId);
  if (!realm || realm.rulerId === null) return;
  ensureHousehold(m, realm);
  appointCouncil(m, realm.id);
  refreshHeir(m, realm);
}

export function onRulerChanged(m: M, e: GameEvents['rulerChanged']): void {
  const realm = realmOf(m, e.realmId);
  if (!realm) return;
  const old = getChar(m, e.oldRulerId);
  if (old && old.deathTick === null) {
    if (old.role === 'ruler') old.role = 'courtier';
    if (e.newRulerId !== old.id) addBio(m, old.id, `Loses the throne of ${realm.name}.`);
  }
  const nw = getLiving(m, e.newRulerId);
  if (nw) {
    if (nw.realmId !== realm.id) moveToRealm(m, nw.id, realm.id);
    nw.role = 'ruler';
    delete nw.ext.reign; // fresh reign record (regnal numeral from this realm's history)
    recordReign(m, realm.id, nw);
    nw.prestige += 10;
    addBio(m, nw.id, `Takes the throne of ${realm.name}.`);
    invalidateCourts(m);
  }
  ensureHousehold(m, realm);
  appointCouncil(m, realm.id);
  refreshHeir(m, realm);
}

export function onRealmDestroyed(m: M, e: GameEvents['realmDestroyed']): void {
  const absorber = realmOf(m, e.absorbedById);
  const court = courtOf(m, e.realmId);
  const ruler = court.find((c) => c.rulerOf === e.realmId) ?? getChar(m, m.world.realms.get(e.realmId)?.rulerId ?? null);
  for (const c of court) {
    if (c.rulerOf !== null) continue;
    const family =
      !!ruler && (c.dynastyId === ruler.dynastyId || ruler.spouseIds.includes(c.id) || c.spouseIds.includes(ruler.id));
    moveToRealm(m, c.id, family && absorber ? absorber.id : null);
  }
}

/** Monthly: characters whose realm vanished drift off as wanderers. */
export function sweepOrphan(m: M, c: Character): void {
  if (c.realmId === null || c.rulerOf !== null) return;
  if (!realmOf(m, c.realmId)) moveToRealm(m, c.id, null);
}

// ---------------------------------------------------------------------------
// yearly
// ---------------------------------------------------------------------------

export function dynastyRenown(m: M): void {
  const gain = new Map<Id, number>();
  for (const id of m.living) {
    const c = m.world.characters.get(id);
    if (!c || c.dynastyId === null || c.rulerOf === null) continue;
    const r = m.world.realms.get(c.rulerOf);
    const g = (r ? r.rank + 1 : 1) * 2 + Math.max(0, c.prestige) / 100;
    gain.set(c.dynastyId, (gain.get(c.dynastyId) ?? 0) + g);
  }
  for (const d of m.world.dynasties.values()) {
    d.renown = Math.max(0, d.renown * 0.985 + (gain.get(d.id) ?? 0));
  }
}

export function yearlyCouncils(m: M): void {
  for (const r of m.world.realms.values()) {
    if (r.destroyedTick !== null || r.rulerId === null) continue;
    if (!getLiving(m, r.rulerId)) continue;
    appointCouncil(m, r.id);
  }
}

// ---------------------------------------------------------------------------
// memory hygiene
// ---------------------------------------------------------------------------

const PRUNE_AGE = 80 * DAYS_PER_YEAR;

function protectedIds(m: M): Set<Id> {
  const s = new Set<Id>();
  for (const r of m.world.realms.values()) {
    if (r.rulerId !== null) s.add(r.rulerId);
    for (const k in r.council) s.add(r.council[k]);
  }
  for (const r of m.world.religions.values()) {
    if (r.founderId !== null) s.add(r.founderId);
    if (r.headId !== null) s.add(r.headId);
  }
  for (const a of m.world.armies.values()) if (a.leaderId !== null) s.add(a.leaderId);
  for (const d of m.world.dynasties.values()) if (d.founderId !== null) s.add(d.founderId);
  return s;
}

/** 0 = prune, 1 = keep for now (re-check later), 2 = keep forever. */
function pruneVerdict(m: M, c: Character, protect: Set<Id>): 0 | 1 | 2 {
  if (c.deathTick === null) return 2;
  if (c.ext.ruled || c.ext.noted || c.rulerOf !== null || c.favorite) return 2;
  if (protect.has(c.id)) return 1;
  if (m.world.tick - c.deathTick <= PRUNE_AGE) return 1;
  for (const kid of c.childIds) {
    const k = m.world.characters.get(kid);
    if (!k) continue;
    if (k.deathTick === null || k.ext.ruled) return 1;
  }
  return 0;
}

export function pruneDead(m: M, budget = 800): number {
  const { world } = m;
  const s = st(m);
  const protect = protectedIds(m);
  const removed = new Set<Id>();
  const q = s.deadQueue;
  const retry: number[] = [];
  let steps = 0;
  while (s.deadHead < q.length && steps++ < budget) {
    const id = q[s.deadHead];
    const due = q[s.deadHead + 1];
    if (due > world.tick) break;
    s.deadHead += 2;
    const c = world.characters.get(id);
    if (!c) continue;
    const v = pruneVerdict(m, c, protect);
    if (v === 0) removed.add(id);
    else if (v === 1) retry.push(id);
  }
  // re-check leftovers held back by living descendants (kept in a side list inside the queue tail)
  const again: Id[] = [];
  for (const id of [...s.recheck, ...retry]) {
    const c = world.characters.get(id);
    if (!c) continue;
    const v = pruneVerdict(m, c, protect);
    if (v === 0) removed.add(id);
    else if (v === 1) again.push(id);
  }
  s.recheck = again;
  if (s.deadHead > 4000) {
    q.splice(0, s.deadHead);
    s.deadHead = 0;
  }
  if (!removed.size) return 0;
  for (const o of world.characters.values()) {
    if (o.fatherId !== null && removed.has(o.fatherId)) o.fatherId = null;
    if (o.motherId !== null && removed.has(o.motherId)) o.motherId = null;
    if (o.spouseIds.length && o.spouseIds.some((x) => removed.has(x))) o.spouseIds = o.spouseIds.filter((x) => !removed.has(x));
    if (o.childIds.length && o.childIds.some((x) => removed.has(x))) o.childIds = o.childIds.filter((x) => !removed.has(x));
    for (const k in o.relations) if (removed.has(+k)) delete o.relations[k];
  }
  for (const d of world.dynasties.values()) {
    if (d.memberIds.some((x) => removed.has(x))) d.memberIds = d.memberIds.filter((x) => !removed.has(x));
  }
  for (const id of removed) world.characters.delete(id);
  s.stats.pruned += removed.size;
  m.seenSize = world.characters.size;
  m.persCache.clear();
  m.opCache.clear();
  return removed.size;
}

/** Rebuild the prune queue from scratch (after loading a save that lacks one). */
export function rebuildDeadQueue(m: M): void {
  const s = st(m);
  const dead: Character[] = [];
  for (const c of m.world.characters.values()) if (c.deathTick !== null) dead.push(c);
  dead.sort((a, b) => (a.deathTick as number) - (b.deathTick as number));
  s.deadQueue = [];
  s.deadHead = 0;
  for (const c of dead) s.deadQueue.push(c.id, (c.deathTick as number) + PRUNE_AGE);
}

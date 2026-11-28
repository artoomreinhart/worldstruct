// Realm kernel: creation, naming, territory bookkeeping, vassalage, rulers, destruction.

import { dist } from '../core/grid';
import type { CreateRealmOpts, TransferReason } from '../core/api';
import { addMod, clamp, hsl, isAlive, years } from '../core/util';
import type { Character, Culture, Government, Id, Realm, Settlement, SuccessionLaw } from '../core/types';
import {
  charOf,
  chron,
  domCulture,
  domFaith,
  initExt,
  liveRealms,
  realmOf,
  type PCtx,
} from './base';
import { addOpinion, relation, setAlliance } from './diplomacy';
import { lawsFor, realmFullName } from './info';

// ---------------------------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------------------------

export function defaultGovernment(culture: Culture | undefined): Government {
  return culture?.ethos === 'nomadic' ? 'nomadic' : 'tribal';
}

export function defaultSuccession(p: PCtx, gov: Government, culture: Culture | undefined): SuccessionLaw {
  const r = p.rng;
  const hier = culture?.values.hierarchy ?? 0;
  switch (gov) {
    case 'tribal':
    case 'chiefdom':
    case 'nomadic':
      return (
        r.weighted<SuccessionLaw>(['strongest', 'tanistry', 'partition'], [0.5, 0.25, 0.25 + Math.max(0, hier) * 0.2]) ??
        'strongest'
      );
    case 'feudal':
      return r.weighted<SuccessionLaw>(['primogeniture', 'partition', 'seniority'], [0.55, 0.3, 0.15]) ?? 'primogeniture';
    case 'despotic':
      return r.weighted<SuccessionLaw>(['primogeniture', 'seniority', 'strongest'], [0.6, 0.2, 0.2]) ?? 'primogeniture';
    case 'republic':
    case 'merchant_republic':
      return 'open';
    case 'theocracy':
      return 'theocratic';
  }
}

function pickColor(p: PCtx, liege: Realm | undefined): { color: number; hue: number } {
  const r = p.rng;
  if (liege && typeof liege.ext.hue === 'number') {
    const hue = liege.ext.hue + (r.chance(0.5) ? 1 : -1) * r.range(9, 22);
    return { hue, color: hsl(hue, r.range(0.5, 0.75), r.range(0.4, 0.6)) };
  }
  const used: number[] = [];
  for (const x of liveRealms(p)) if (typeof x.ext.hue === 'number') used.push(x.ext.hue);
  let best = r.range(0, 360);
  let bestD = -1;
  for (let i = 0; i < 16; i++) {
    const h = r.range(0, 360);
    let md = 360;
    for (const u of used) {
      const d = Math.abs(h - u);
      md = Math.min(md, d > 180 ? 360 - d : d);
    }
    if (md > bestD) {
      bestD = md;
      best = h;
    }
  }
  return { hue: best, color: hsl(best, r.range(0.55, 0.8), r.range(0.42, 0.58)) };
}

/** Create a ruler (+ dynasty) for a realm from its culture. */
export function makeRuler(p: PCtx, realmId: Id, cultureId: Id, religionId: Id, role: 'ruler' | 'courtier' = 'ruler'): Character | undefined {
  const c = p.ctx.api.characters.createCharacter({
    cultureId,
    religionId,
    age: p.rng.int(25, 45),
    role,
    realmId,
  });
  if (!c || typeof c !== 'object') return undefined;
  if (c.dynastyId === null || c.dynastyId === undefined) {
    const d = p.ctx.api.characters.createDynasty(cultureId, c.id);
    if (d && typeof d === 'object') {
      c.dynastyId = d.id;
      if (!d.memberIds.includes(c.id)) d.memberIds.push(c.id);
    }
  }
  return c;
}

// ---------------------------------------------------------------------------------------------
// createRealm
// ---------------------------------------------------------------------------------------------

export function createRealm(p: PCtx, opts: CreateRealmOpts): Realm {
  const { world, ctx } = p;
  const culture = world.cultures.get(opts.cultureId);
  const liege = realmOf(p, opts.liegeId);
  const gov = opts.government ?? defaultGovernment(culture);
  const col = opts.color !== undefined ? { color: opts.color, hue: undefined as number | undefined } : pickColor(p, liege);
  const id = ctx.newId();
  const realm: Realm = {
    id,
    name: opts.name ?? '',
    color: col.color,
    foundedTick: world.tick,
    destroyedTick: null,
    rulerId: null,
    capitalId: -1,
    settlementIds: [],
    liegeId: null,
    vassalIds: [],
    rank: 0,
    government: gov,
    succession: defaultSuccession(p, gov, culture),
    genderLaw: culture?.genderLaw ?? 'male_preference',
    centralization: gov === 'despotic' ? 3 : gov === 'feudal' ? 1 : gov === 'tribal' || gov === 'nomadic' ? 0 : 1,
    tolerance: 1,
    cultureId: opts.cultureId,
    religionId: opts.religionId,
    treasury: 20,
    income: 0,
    stability: 60,
    legitimacy: 80,
    prestige: 0,
    relations: {},
    claims: [],
    warIds: [],
    factions: [],
    council: {},
    landless: !!opts.landless,
    mods: [],
    ext: {},
  };
  if (col.hue !== undefined) realm.ext.hue = col.hue;
  initExt(realm, world.tick);
  world.realms.set(id, realm);
  p.cache.liveDirty = true;
  p.cache.nbrDirty = true;

  // ruler
  let ruler = opts.rulerId !== undefined ? charOf(p, opts.rulerId) : undefined;
  if (ruler && ruler.rulerOf !== null && ruler.rulerOf !== id && realmOf(p, ruler.rulerOf)) ruler = undefined;
  if (!ruler) ruler = makeRuler(p, id, opts.cultureId, opts.religionId);
  if (ruler) {
    realm.rulerId = ruler.id;
    ruler.rulerOf = id;
    ruler.realmId = id;
    ruler.role = 'ruler';
    ruler.claims = ruler.claims.filter((x) => x !== id);
    const old = opts.rulerId !== undefined && ruler.id === opts.rulerId;
    if (old) ctx.api.characters.moveToRealm(ruler.id, id);
    const council = ctx.api.characters.appointCouncil(id);
    if (council && typeof council === 'object') realm.council = council;
  }

  if (liege) setLiege(p, id, liege.id);
  ctx.events.emit('realmCreated', { realmId: id });
  return realm;
}

// ---------------------------------------------------------------------------------------------
// Naming
// ---------------------------------------------------------------------------------------------

export function ensureName(p: PCtx, r: Realm, hint?: string): void {
  if (r.name) return;
  const taken = new Set<string>();
  for (const o of liveRealms(p)) if (o.name) taken.add(o.name);
  for (let i = 0; i < 8; i++) {
    const n = p.ctx.api.culture.name(r.cultureId, 'realm');
    if (typeof n === 'string' && n && !taken.has(n)) {
      r.name = n;
      return;
    }
  }
  let base = hint && !taken.has(hint) ? hint : `Realm ${r.id}`;
  if (taken.has(base)) base = `${base} ${r.id}`;
  r.name = base;
}

// ---------------------------------------------------------------------------------------------
// Capital / ruler upkeep
// ---------------------------------------------------------------------------------------------

export function ensureCapital(p: PCtx, r: Realm): void {
  if (r.capitalId !== -1 && r.settlementIds.includes(r.capitalId) && p.world.settlements.has(r.capitalId)) return;
  let best = -1;
  let bestPop = -1;
  for (const sid of r.settlementIds) {
    const s = p.world.settlements.get(sid);
    if (s && s.pop > bestPop) {
      bestPop = s.pop;
      best = sid;
    }
  }
  r.capitalId = best;
}

/** Make sure a living realm has a ruler; rebuild one from the realm's culture if everything else failed. */
export function ensureRuler(p: PCtx, r: Realm): void {
  if (charOf(p, r.rulerId)) return;
  const c = makeRuler(p, r.id, r.cultureId, r.religionId);
  if (c) setRuler(p, r.id, c.id, 'rebuilt');
}

// ---------------------------------------------------------------------------------------------
// Vassalage
// ---------------------------------------------------------------------------------------------

export function setLiege(p: PCtx, vassalId: Id, liegeId: Id | null): void {
  const v = realmOf(p, vassalId);
  if (!v) return;
  const newLiege = liegeId === null ? undefined : realmOf(p, liegeId);
  if (liegeId !== null && !newLiege) return;
  if (newLiege) {
    if (newLiege.id === v.id) return;
    // no cycles: walking up from the new liege must never reach the vassal
    let id: Id | null = newLiege.id;
    for (let guard = 0; id !== null && guard < 32; guard++) {
      if (id === v.id) return;
      id = p.world.realms.get(id)?.liegeId ?? null;
    }
  }
  const oldId = v.liegeId;
  const newId = newLiege ? newLiege.id : null;
  if (oldId === newId) return;
  if (oldId !== null) {
    const old = p.world.realms.get(oldId);
    if (old) old.vassalIds = old.vassalIds.filter((x) => x !== v.id);
  }
  v.liegeId = newId;
  if (newLiege) {
    if (!newLiege.vassalIds.includes(v.id)) newLiege.vassalIds.push(v.id);
    setAlliance(p, v.id, newLiege.id, false);
    v.ext.vassalSince = p.world.tick;
    v.factions = [];
  } else {
    v.ext.independentSince = p.world.tick;
  }
  p.cache.nbrDirty = true;
  p.ctx.events.emit('vassalageChanged', { realmId: v.id, oldLiegeId: oldId, newLiegeId: newId });
}

// ---------------------------------------------------------------------------------------------
// Rulers
// ---------------------------------------------------------------------------------------------

function legitForReason(reason: string): number {
  if (/found/.test(reason)) return 85;
  if (/inherit|heir|succes|union/.test(reason)) return 78;
  if (/elect|appoint|theocra/.test(reason)) return 72;
  if (/abdic/.test(reason)) return 70;
  if (/partition/.test(reason)) return 65;
  if (/regen/.test(reason)) return 55;
  if (/rebuil|restor/.test(reason)) return 55;
  if (/civil/.test(reason)) return 45;
  if (/usurp|seiz|overthr|coup|strong/.test(reason)) return 40;
  return 60;
}

const DEPOSING = /civil|overthr|usurp|coup|depos|seiz|revolt/;

export function setRuler(p: PCtx, realmId: Id, characterId: Id | null, reason: string): void {
  const { world, ctx } = p;
  const r = realmOf(p, realmId);
  if (!r) return;
  let next: Character | undefined;
  if (characterId !== null) {
    next = charOf(p, characterId);
    if (!next) return;
  }
  const oldId = r.rulerId;
  if (oldId === (next ? next.id : null)) return;
  const old = oldId !== null ? world.characters.get(oldId) : undefined;
  if (old) {
    if (old.rulerOf === r.id) old.rulerOf = null;
    if (isAlive(old)) {
      if (!old.claims.includes(r.id)) old.claims.push(r.id);
      if (DEPOSING.test(reason)) {
        old.role = 'wanderer';
        ctx.api.characters.moveToRealm(old.id, null);
        if (old.realmId === r.id) old.realmId = null;
      } else if (old.role === 'ruler') {
        old.role = 'courtier';
      }
    }
  }
  if (next) {
    // a character rules at most one realm
    if (next.rulerOf !== null && next.rulerOf !== r.id) {
      const other = world.realms.get(next.rulerOf);
      if (other && other.rulerId === next.id) other.rulerId = null;
    }
    next.rulerOf = r.id;
    next.role = 'ruler';
    next.claims = next.claims.filter((x) => x !== r.id);
    if (next.realmId !== r.id) {
      ctx.api.characters.moveToRealm(next.id, r.id);
      next.realmId = r.id;
    }
    if (world.cultures.has(next.cultureId)) r.cultureId = next.cultureId;
    if (world.religions.has(next.religionId)) r.religionId = next.religionId;
  }
  r.rulerId = next ? next.id : null;
  r.legitimacy = legitForReason(reason);
  r.ext.enthroned = world.tick;
  r.ext.regencyUntil = 0;
  if (next) {
    const council = ctx.api.characters.appointCouncil(r.id);
    if (council && typeof council === 'object') r.council = council;
  } else {
    r.council = {};
  }
  ctx.events.emit('rulerChanged', { realmId: r.id, oldRulerId: oldId, newRulerId: next ? next.id : null, reason });
}

// ---------------------------------------------------------------------------------------------
// Settlements
// ---------------------------------------------------------------------------------------------

export function transferSettlement(p: PCtx, settlementId: Id, toRealmId: Id, reason: TransferReason): void {
  const { world, ctx } = p;
  const s = world.settlements.get(settlementId);
  const to = realmOf(p, toRealmId);
  if (!s || !to || s.realmId === toRealmId) return;
  const from = world.realms.get(s.realmId);
  if (from) {
    from.settlementIds = from.settlementIds.filter((x) => x !== s.id);
    if (from.capitalId === s.id) ensureCapital(p, from);
  }
  const fromId = s.realmId;
  s.realmId = to.id;
  s.occupiedBy = null;
  if (!to.settlementIds.includes(s.id)) to.settlementIds.push(s.id);
  to.landless = false;
  if (to.capitalId === -1 || !to.settlementIds.includes(to.capitalId)) to.capitalId = s.id;
  to.claims = to.claims.filter((x) => x !== s.id);
  const wasRebel = to.ext.rebel as { kind: string } | undefined;
  if (wasRebel) {
    // victorious rebels become a proper realm named in their own tongue
    delete to.ext.rebel;
    to.name = '';
  }
  ensureName(p, to, s.name);
  if (wasRebel) {
    chron(
      p,
      'politics',
      wasRebel.kind === 'cultural' || wasRebel.kind === 'religious' ? 2 : 1,
      `The rebels of ${s.name} win their freedom and found the ${realmFullName(to)}.`,
      [{ type: 'realm', id: to.id }, { type: 'settlement', id: s.id }],
      { x: s.x, y: s.y },
    );
  }
  // recently changed hands: restless after conquest, relieved after liberation
  const delta = reason === 'conquest' ? 8 : reason === 'revolt' || reason === 'independence' ? -5 : 0;
  if (delta !== 0) {
    addMod(s.mods, {
      id: 'transfer_unrest',
      label: reason === 'conquest' ? 'Recently conquered' : 'Newly liberated',
      untilTick: world.tick + years(3),
      effects: { unrest: delta },
    });
  }
  p.cache.nbrDirty = true;
  ctx.events.emit('settlementTransferred', { settlementId: s.id, fromRealmId: fromId, toRealmId: to.id, reason });
  if (from && from.destroyedTick === null && !from.ext.dying && from.settlementIds.length === 0 && !from.landless) {
    destroyRealmInternal(p, from.id, reason === 'conquest' ? 'conquered' : 'absorbed', to.id, false);
  }
}

/** Split settlements into geographic clusters (largest settlement seeds each cluster). */
export function clusterSettlements(p: PCtx, sids: Id[], maxClusters = 6): Settlement[][] {
  const all: Settlement[] = [];
  for (const id of sids) {
    const s = p.world.settlements.get(id);
    if (s) all.push(s);
  }
  for (let radius = 12; radius < 80; radius += 8) {
    const left = all.slice().sort((a, b) => b.pop - a.pop);
    const out: Settlement[][] = [];
    while (left.length) {
      const seed = left.shift()!;
      const grp = [seed];
      for (let i = left.length - 1; i >= 0; i--) {
        if (dist(seed.x, seed.y, left[i].x, left[i].y) <= radius) grp.push(left.splice(i, 1)[0]);
      }
      out.push(grp);
    }
    if (out.length <= maxClusters) return out;
  }
  return [all];
}

/**
 * Break settlements away from a realm into independent successor realms (one per geographic cluster).
 * Returns the new realms.
 */
export function fragment(p: PCtx, realm: Realm, sids: Id[], reason: string): Realm[] {
  const made: Realm[] = [];
  const gov: Government = (['tribal', 'chiefdom', 'feudal', 'despotic', 'nomadic'] as Government[]).includes(realm.government)
    ? realm.government
    : realm.government === 'theocracy'
      ? 'theocracy'
      : realm.government === 'republic' || realm.government === 'merchant_republic'
        ? realm.government
        : 'tribal';
  for (const group of clusterSettlements(p, sids)) {
    const seed = group[0];
    const nr = createRealm(p, {
      cultureId: domCulture(p, seed.cultures, realm.cultureId),
      religionId: domFaith(p, seed.religions, realm.religionId),
      government: gov,
    });
    nr.centralization = Math.min(nr.centralization, realm.centralization);
    for (const s of group) transferSettlement(p, s.id, nr.id, 'independence');
    made.push(nr);
  }
  for (let i = 0; i < made.length; i++) {
    for (let j = i + 1; j < made.length; j++) addOpinion(p, made[i].id, made[j].id, -8);
  }
  void reason;
  return made;
}

// ---------------------------------------------------------------------------------------------
// Destruction
// ---------------------------------------------------------------------------------------------

export function destroyRealmInternal(p: PCtx, id: Id, reason: string, absorbedById: Id | null, quiet: boolean): void {
  const { world, ctx } = p;
  const r = realmOf(p, id);
  if (!r || r.ext.dying) return;
  r.ext.dying = true;
  const fullName = realmFullName(r);
  const rank = r.rank;
  const absorber = absorbedById !== null && absorbedById !== id ? realmOf(p, absorbedById) : undefined;
  const at = world.settlements.get(r.capitalId);

  ctx.api.military.removeFromWars(id);
  const armyIds: Id[] = [];
  for (const a of world.armies.values()) if (a.realmId === id) armyIds.push(a.id);
  for (const aid of armyIds) ctx.api.military.disbandArmy(aid);

  // vassals pass to the absorber or go free
  for (const vid of r.vassalIds.slice()) {
    const target = absorber && vid !== absorber.id ? absorber.id : null;
    setLiege(p, vid, target);
    const v = world.realms.get(vid);
    if (v && v.liegeId === id) setLiege(p, vid, null);
  }
  setLiege(p, id, null);

  // diplomacy: forget this realm
  for (const o of world.realms.values()) {
    if (o.id !== id && o.relations[id]) delete o.relations[id];
  }

  // ruler and court
  const ruler = r.rulerId !== null ? world.characters.get(r.rulerId) : undefined;
  if (ruler) {
    ruler.rulerOf = null;
    if (isAlive(ruler)) {
      ruler.role = absorber ? 'courtier' : 'wanderer';
      if (!ruler.claims.includes(id)) ruler.claims.push(id);
    }
  }
  r.ext.lastRulerId = r.rulerId;
  for (const c of world.characters.values()) {
    if (c.realmId !== id || c.deathTick !== null) continue;
    ctx.api.characters.moveToRealm(c.id, absorber ? absorber.id : null);
    if (c.realmId === id) c.realmId = absorber ? absorber.id : null;
  }
  r.rulerId = null;

  // land
  const sids = r.settlementIds.slice();
  if (sids.length) {
    if (absorber) {
      const tr: TransferReason = /union|inherit|escheat|absorb/.test(reason) ? 'inheritance' : 'conquest';
      for (const sid of sids) transferSettlement(p, sid, absorber.id, tr);
    } else {
      fragment(p, r, sids, reason);
    }
  }
  r.settlementIds = [];
  r.capitalId = -1;
  r.vassalIds = [];
  r.warIds = [];
  r.factions = [];
  r.council = {};
  r.destroyedTick = world.tick;
  p.cache.liveDirty = true;
  p.cache.nbrDirty = true;

  if (!quiet && !r.landless && !r.ext.rebel && reason !== 'stillborn') {
    const text = absorber
      ? `The ${fullName} is swallowed by the ${realmFullName(absorber)}.`
      : /collaps|shatter/.test(reason)
        ? `The ${fullName} collapses into warring successor states.`
        : `The ${fullName} ceases to exist.`;
    const imp: 1 | 2 | 3 = rank >= 4 ? 3 : rank >= 2 ? 2 : 1;
    chron(p, 'politics', imp, text, [{ type: 'realm', id }], at);
  }
  ctx.events.emit('realmDestroyed', { realmId: id, reason, absorbedById: absorber ? absorber.id : null });
}

export function destroyRealm(p: PCtx, id: Id, reason: string, absorbedById?: Id | null): void {
  destroyRealmInternal(p, id, reason, absorbedById ?? null, false);
}


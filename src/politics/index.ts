// Politics module: realms, governments, vassalage, succession, diplomacy, factions, revolts, ruler AI.

import type { Ctx, PoliticsApi } from '../core/api';
import { DAYS_PER_MONTH } from '../core/constants';
import { years } from '../core/util';
import type { Character, Id } from '../core/types';
import { evaluateRealm, onWarEnded } from './ai';
import { charOf, initExt, liveRealmIds, liveRealms, makeCache, realmOf, type PCtx } from './base';
import { addClaim, addOpinion, alliesOf, opinion, relation, setAlliance } from './diplomacy';
import { monthlyUpkeep, yearlyRealms } from './economy';
import { governmentInfo, realmFullName, realmRulerTitle, successionInfo } from './info';
import {
  createRealm,
  destroyRealm,
  destroyRealmInternal,
  ensureCapital,
  ensureName,
  setLiege,
  setRuler,
  transferSettlement,
} from './realms';
import { onRulerDied } from './succession';
import { monthlyFactions, monthlyUnrest, triggerRevolt, yearlyDemesne } from './vassals';

export function install(ctx: Ctx): void {
  const p: PCtx = { ctx, world: ctx.world, rng: ctx.rng, cache: makeCache() };

  const api: PoliticsApi = {
    createRealm: (opts) => createRealm(p, opts),
    destroyRealm: (id, reason, absorbedById) => destroyRealm(p, id, reason, absorbedById),
    transferSettlement: (sid, to, reason) => transferSettlement(p, sid, to, reason),
    setRuler: (realmId, charId, reason) => setRuler(p, realmId, charId, reason),
    setLiege: (v, l) => setLiege(p, v, l),
    relation: (a, b) => relation(p, a, b),
    opinion: (a, b) => opinion(p, a, b),
    addOpinion: (a, b, d) => addOpinion(p, a, b, d),
    alliesOf: (id) => alliesOf(p, id),
    setAlliance: (a, b, v) => setAlliance(p, a, b, v),
    addClaim: (r, s) => addClaim(p, r, s),
    triggerRevolt: (sid, kind) => triggerRevolt(p, sid, kind),
    fullName: (id) => {
      const r = p.world.realms.get(id);
      return r ? realmFullName(r) : 'Unknown Realm';
    },
    rulerTitle: (id, sex) => {
      const r = p.world.realms.get(id);
      return r ? realmRulerTitle(r, sex) : sex === 'm' ? 'Lord' : 'Lady';
    },
    governmentInfo,
    successionInfo,
  };
  ctx.api.politics = api;

  // ---- systems -------------------------------------------------------------------------------
  ctx.addSystem({
    id: 'politics',
    daily(world) {
      // staggered ruler AI: every independent realm is evaluated about once a month
      const tick = world.tick;
      for (const id of liveRealmIds(p).slice()) {
        if ((tick + id) % DAYS_PER_MONTH !== 0) continue;
        const r = realmOf(p, id);
        if (r) evaluateRealm(p, r);
      }
    },
    monthly() {
      monthlyUpkeep(p);
      monthlyFactions(p);
      monthlyUnrest(p);
      driftRelations();
    },
    yearly() {
      p.cache.nbrDirty = true;
      yearlyRealms(p);
      for (const r of liveRealms(p)) yearlyDemesne(p, r);
      decayMarriages();
    },
  });

  function driftRelations(): void {
    for (const r of liveRealms(p)) {
      for (const k in r.relations) {
        const rel = r.relations[k];
        if (rel.opinion !== 0) {
          rel.opinion *= 0.97;
          if (Math.abs(rel.opinion) < 0.5) rel.opinion = 0;
        }
      }
    }
  }

  function decayMarriages(): void {
    for (const r of liveRealms(p)) {
      for (const k in r.relations) {
        const rel = r.relations[k];
        if (rel.marriageTies > 0 && p.rng.chance(0.1)) rel.marriageTies--;
      }
    }
  }

  // ---- events --------------------------------------------------------------------------------
  const ev = ctx.events;

  ev.on('worldReady', () => {
    Object.assign(p.cache, makeCache());
    for (const r of liveRealms(p)) {
      initExt(r, p.world.tick);
      if (r.settlementIds.length) ensureCapital(p, r);
    }
  });

  ev.on('realmCreated', () => {
    p.cache.liveDirty = true;
    p.cache.nbrDirty = true;
  });
  ev.on('realmDestroyed', () => {
    p.cache.liveDirty = true;
    p.cache.nbrDirty = true;
  });
  ev.on('settlementTransferred', () => {
    p.cache.nbrDirty = true;
  });

  ev.on('settlementFounded', ({ settlementId }) => {
    const s = p.world.settlements.get(settlementId);
    if (!s) return;
    const r = realmOf(p, s.realmId);
    p.cache.nbrDirty = true;
    if (!r) return;
    r.landless = false;
    ensureName(p, r, s.name);
    ensureCapital(p, r);
  });

  ev.on('settlementDestroyed', ({ settlementId, realmId }) => {
    p.cache.nbrDirty = true;
    const r = realmOf(p, realmId);
    if (!r) return;
    if (r.settlementIds.includes(settlementId)) r.settlementIds = r.settlementIds.filter((x) => x !== settlementId);
    if (r.capitalId === settlementId) r.capitalId = -1;
    ensureCapital(p, r);
    if (r.settlementIds.length === 0 && !r.landless && !r.ext.rebel) {
      destroyRealmInternal(p, r.id, 'ruined', null, false);
    }
  });

  ev.on('characterDied', ({ characterId }) => {
    const c = p.world.characters.get(characterId);
    if (!c) return;
    if (c.rulerOf !== null) onRulerDied(p, characterId);
    // a dissolved marriage weakens the dynastic tie
    for (const sid of c.spouseIds) {
      const sp = p.world.characters.get(sid);
      if (sp) adjustMarriage(c, sp, -1);
    }
  });

  ev.on('characterMarried', ({ aId, bId }) => {
    const a = p.world.characters.get(aId);
    const b = p.world.characters.get(bId);
    if (a && b) adjustMarriage(a, b, 1);
  });

  ev.on('warEnded', ({ warId, result }) => onWarEnded(p, warId, result));

  function origins(c: Character): Id[] {
    const out: Id[] = [];
    const push = (id: Id | null) => {
      if (id !== null && realmOf(p, id) && !out.includes(id)) out.push(id);
    };
    push(c.rulerOf);
    push(c.realmId);
    for (const pid of [c.fatherId, c.motherId]) {
      const par = pid !== null ? p.world.characters.get(pid) : undefined;
      if (par) {
        push(par.rulerOf);
        push(par.realmId);
      }
    }
    return out;
  }

  function adjustMarriage(a: Character, b: Character, d: number): void {
    const A = origins(a);
    const B = origins(b);
    const shared = A.filter((x) => B.includes(x));
    const a1 = A.filter((x) => !B.includes(x));
    const b1 = B.filter((x) => !A.includes(x));
    let ra: Id | undefined = a1[0];
    let rb: Id | undefined = b1[0];
    if (ra === undefined && rb !== undefined) ra = shared[0];
    else if (rb === undefined && ra !== undefined) rb = shared[0];
    if (ra === undefined || rb === undefined || ra === rb) return;
    const x = relation(p, ra, rb);
    const y = relation(p, rb, ra);
    x.marriageTies = Math.max(0, x.marriageTies + d);
    y.marriageTies = Math.max(0, y.marriageTies + d);
    if (d > 0) addOpinion(p, ra, rb, 8);
  }

  // keep helpers referenced for tree-shaking-free clarity
  void charOf;
  void years;
}

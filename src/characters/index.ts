// Characters module: CK-style people, dynasties, life cycle, marriage, relationships, schemes, personal events.

import { DAYS_PER_MONTH } from '../core/constants';
import type { CharactersApi, Ctx } from '../core/api';
import {
  addBio,
  addModifier,
  addOpinion,
  addTrait,
  createCharacter,
  createDynasty,
  fullName,
  kill,
  moveToRealm,
  personality,
  removeTrait,
} from './core';
import { appointCouncil, courtOf, marry, pickCommander, realmMonthly } from './court';
import { onBattle, onWarEnded, yearlyChar } from './events';
import {
  dynastyRenown,
  onRealmCreated,
  onRealmDestroyed,
  onRulerChanged,
  pruneDead,
  rebuildDeadQueue,
  sweepOrphan,
  yearlyCouncils,
} from './handlers';
import { monthlyChar } from './lifecycle';
import { opinion, relationStep } from './opinion';
import { schemeStep } from './schemes';
import { heirs } from './succession';
import { rebuildLiving, st, syncLiving, type M } from './state';
import { traitInfoOf } from './traits';

export function install(ctx: Ctx): void {
  const { world } = ctx;
  const m: M = {
    ctx,
    world,
    rng: ctx.rng,
    api: null as unknown as CharactersApi,
    living: new Set(),
    seenSize: -1,
    courtCache: new Map(),
    monthly: Array.from({ length: DAYS_PER_MONTH }, () => new Set()),
    relationKeys: new WeakMap(),
    courtDirty: true,
    persCache: new Map(),
    opCache: new Map(),
    opTick: 0,
    nbrCache: new Map(),
    nbrYear: -1,
  };

  const api: CharactersApi = {
    createCharacter: (o) => createCharacter(m, o),
    createDynasty: (cultureId, founderId, name) => createDynasty(m, cultureId, founderId, name),
    kill: (id, cause, killerId = null) => kill(m, id, cause, killerId),
    opinion: (a, b) => opinion(m, a, b),
    personality: (id) => personality(m, id),
    marry: (a, b) => marry(m, a, b),
    heirs: (id, law, gender) => heirs(m, id, law, gender),
    pickCommander: (realmId) => pickCommander(m, realmId),
    appointCouncil: (realmId) => appointCouncil(m, realmId),
    courtOf: (realmId) => courtOf(m, realmId),
    addTrait: (id, t) => addTrait(m, id, t),
    removeTrait: (id, t) => removeTrait(m, id, t),
    addModifier: (id, mod) => addModifier(m, id, mod),
    addOpinion: (a, b, d) => addOpinion(m, a, b, d),
    addBio: (id, text) => addBio(m, id, text),
    moveToRealm: (id, realmId) => moveToRealm(m, id, realmId),
    traitInfo: (id) => traitInfoOf(id),
    fullName: (id) => fullName(m, id),
  };
  m.api = api;
  ctx.api.characters = api;
  st(m);
  rebuildLiving(m);

  const rebuild = (): void => {
    st(m);
    rebuildLiving(m);
    m.persCache.clear();
    m.opCache.clear();
    m.nbrCache.clear();
    m.nbrYear = -1;
    if (!st(m).deadQueue.length) rebuildDeadQueue(m);
  };
  ctx.events.on('worldReady', rebuild);
  ctx.events.on('realmCreated', (e) => onRealmCreated(m, e));
  ctx.events.on('rulerChanged', (e) => onRulerChanged(m, e));
  ctx.events.on('realmDestroyed', (e) => onRealmDestroyed(m, e));
  ctx.events.on('warEnded', (e) => onWarEnded(m, e));
  ctx.events.on('battleFought', (e) => onBattle(m, e));

  ctx.addSystem({
    id: 'characters',
    daily(w) {
      syncLiving(m);
      const tick = w.tick;
      // Snapshot before births and deaths can mutate today's roster.
      const due = Array.from(m.monthly[(DAYS_PER_MONTH - tick % DAYS_PER_MONTH) % DAYS_PER_MONTH]);
      for (const id of due) {
        const c = w.characters.get(id);
        if (!c || c.deathTick !== null) continue;
        monthlyChar(m, c);
        if (c.deathTick !== null) continue;
        sweepOrphan(m, c);
        relationStep(m, c);
        schemeStep(m, c);
        if (c.deathTick === null && (tick + id) % 360 === 0) yearlyChar(m, c);
      }
    },
    monthly(w) {
      syncLiving(m);
      for (const r of w.realms.values()) if (r.destroyedTick === null) realmMonthly(m, r);
    },
    yearly() {
      dynastyRenown(m);
      yearlyCouncils(m);
      pruneDead(m);
    },
  });
}

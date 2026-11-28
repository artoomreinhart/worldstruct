import { describe, expect, it, vi } from 'vitest';
import type { Id } from '../core/types';
import { years } from '../core/util';
import { rankForSize } from './economy';
import { mkCulture, mkGame } from './testkit';

function count(ctx: any, ev: string) {
  const fn = vi.fn();
  ctx.events.on(ev, fn);
  return fn;
}

describe('createRealm', () => {
  it('produces a complete realm with a ruler and dynasty', () => {
    const { ctx, world, politics, state } = mkGame();
    const created = count(ctx, 'realmCreated');
    const r = politics.createRealm({ cultureId: 1, religionId: 1 });
    expect(created).toHaveBeenCalledTimes(1);
    expect(world.realms.get(r.id)).toBe(r);
    expect(r.name).toBe('');
    expect(r.capitalId).toBe(-1);
    expect(r.government).toBe('tribal');
    expect(['strongest', 'tanistry', 'partition']).toContain(r.succession);
    expect(r.genderLaw).toBe('male_preference');
    expect(typeof r.color).toBe('number');
    expect(r.destroyedTick).toBeNull();
    expect(r.rulerId).not.toBeNull();
    const ruler = world.characters.get(r.rulerId!)!;
    expect(ruler.rulerOf).toBe(r.id);
    expect(ruler.realmId).toBe(r.id);
    expect(ruler.role).toBe('ruler');
    expect(ruler.dynastyId).not.toBeNull();
    expect(world.dynasties.has(ruler.dynastyId!)).toBe(true);
    expect(state.names).toBe(0); // not named yet
    expect(r.stability).toBeGreaterThan(0);
    expect(r.relations).toEqual({});
  });

  it('nomadic cultures start as nomadic hordes; republics get open succession', () => {
    const { world, politics } = mkGame();
    const nomad = { ...mkCulture(5), ethos: 'nomadic' as const };
    world.cultures.set(5, nomad);
    expect(politics.createRealm({ cultureId: 5, religionId: 1 }).government).toBe('nomadic');
    const rep = politics.createRealm({ cultureId: 1, religionId: 1, government: 'republic' });
    expect(rep.succession).toBe('open');
    expect(politics.createRealm({ cultureId: 1, religionId: 1, government: 'theocracy' }).succession).toBe('theocratic');
  });

  it('uses a given ruler and keeps colours apart; vassal colour is near the liege', () => {
    const { world, politics, addChar } = mkGame();
    const c = addChar();
    const a = politics.createRealm({ cultureId: 1, religionId: 1, rulerId: c.id });
    expect(a.rulerId).toBe(c.id);
    expect(world.characters.get(c.id)!.rulerOf).toBe(a.id);
    const b = politics.createRealm({ cultureId: 1, religionId: 1 });
    expect(a.color).not.toBe(b.color);
    const v = politics.createRealm({ cultureId: 1, religionId: 1, liegeId: a.id });
    expect(v.liegeId).toBe(a.id);
    expect(a.vassalIds).toContain(v.id);
    const hueDiff = Math.abs(v.ext.hue - a.ext.hue);
    expect(Math.min(hueDiff, 360 - hueDiff)).toBeLessThan(30);
  });

  it('names the realm when its first settlement is founded, uniquely', () => {
    const { ctx, politics, addSettlement } = mkGame();
    const a = politics.createRealm({ cultureId: 1, religionId: 1 });
    const b = politics.createRealm({ cultureId: 1, religionId: 1 });
    const sa = addSettlement(a.id);
    const sb = addSettlement(b.id);
    ctx.events.emit('settlementFounded', { settlementId: sa.id });
    ctx.events.emit('settlementFounded', { settlementId: sb.id });
    expect(a.name).not.toBe('');
    expect(b.name).not.toBe('');
    expect(a.name).not.toBe(b.name);
    expect(politics.fullName(a.id)).toBe(`${a.name} Tribe`);
  });

  it('full names and titles by government and rank', () => {
    const { politics } = mkGame();
    const r = politics.createRealm({ cultureId: 1, religionId: 1, name: 'Avaria' });
    expect(politics.fullName(r.id)).toBe('Avaria Tribe');
    expect(politics.rulerTitle(r.id, 'f')).toBe('Chieftess');
    r.government = 'feudal';
    r.rank = 3;
    expect(politics.fullName(r.id)).toBe('Kingdom of Avaria');
    expect(politics.rulerTitle(r.id, 'f')).toBe('Queen');
    r.rank = 4;
    expect(politics.fullName(r.id)).toBe('Avaria Empire');
    expect(politics.rulerTitle(r.id, 'm')).toBe('Emperor');
    r.government = 'merchant_republic';
    r.rank = 2;
    expect(politics.fullName(r.id)).toBe('Most Serene Republic of Avaria');
    expect(politics.rulerTitle(r.id, 'm')).toBe('Doge');
    r.government = 'theocracy';
    expect(politics.fullName(r.id)).toBe('Holy See of Avaria');
    r.government = 'nomadic';
    expect(politics.fullName(r.id)).toBe('Khanate of Avaria');
    expect(politics.rulerTitle(r.id, 'f')).toBe('Khatun');
    expect(politics.governmentInfo('feudal').name).toBeTruthy();
    expect(politics.successionInfo('partition').name).toBeTruthy();
  });
});

describe('transferSettlement', () => {
  it('keeps bookkeeping consistent, reseats capitals and destroys an emptied realm once', () => {
    const { ctx, world, politics, addSettlement } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const B = politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    const a1 = addSettlement(A.id, { pop: 500 });
    const a2 = addSettlement(A.id, { pop: 200 });
    const a3 = addSettlement(A.id, { pop: 900 });
    const b1 = addSettlement(B.id);
    expect(A.capitalId).toBe(a1.id);
    const transferred = count(ctx, 'settlementTransferred');
    const destroyed = count(ctx, 'realmDestroyed');
    a1.occupiedBy = B.id;

    politics.transferSettlement(a1.id, B.id, 'conquest');
    expect(transferred).toHaveBeenCalledTimes(1);
    expect(transferred).toHaveBeenCalledWith({ settlementId: a1.id, fromRealmId: A.id, toRealmId: B.id, reason: 'conquest' });
    expect(a1.realmId).toBe(B.id);
    expect(a1.occupiedBy).toBeNull();
    expect(A.settlementIds).toEqual([a2.id, a3.id]);
    expect(B.settlementIds).toContain(a1.id);
    expect(A.capitalId).toBe(a3.id); // largest remaining
    expect(B.capitalId).toBe(b1.id);

    // transferring to the owner is a no-op
    politics.transferSettlement(a1.id, B.id, 'conquest');
    expect(transferred).toHaveBeenCalledTimes(1);

    politics.transferSettlement(a2.id, B.id, 'conquest');
    expect(destroyed).not.toHaveBeenCalled();
    politics.transferSettlement(a3.id, B.id, 'conquest');
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(destroyed).toHaveBeenCalledWith({ realmId: A.id, reason: 'conquered', absorbedById: B.id });
    expect(A.destroyedTick).toBe(world.tick);
    expect(A.settlementIds).toEqual([]);
    expect(B.settlementIds.length).toBe(4);
    // the dead realm's ruler is unseated with a claim
    const ruler = world.characters.get(A.rulerId ?? -1);
    expect(A.rulerId).toBeNull();
    expect(ctx.api.military.removeFromWars).toHaveBeenCalledWith(A.id);
  });

  it('landless realms receiving a settlement stop being landless; rebels become proper realms', () => {
    const { world, politics, addSettlement } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    addSettlement(A.id);
    const s = addSettlement(A.id);
    const R = politics.createRealm({ cultureId: 1, religionId: 1, landless: true, name: 'Rebs' });
    R.ext.rebel = { kind: 'peasant', settlementId: s.id, ownerId: A.id };
    expect(R.landless).toBe(true);
    politics.transferSettlement(s.id, R.id, 'revolt');
    expect(R.landless).toBe(false);
    expect(R.capitalId).toBe(s.id);
    expect(R.ext.rebel).toBeUndefined();
    expect(R.name).not.toBe('Rebs');
    expect(world.chronicle.length).toBeGreaterThan(0);
  });

  it('does not destroy a landless realm that loses nothing', () => {
    const { politics } = mkGame();
    const R = politics.createRealm({ cultureId: 1, religionId: 1, landless: true });
    expect(R.destroyedTick).toBeNull();
  });
});

describe('setLiege', () => {
  it('maintains both sides, emits events and refuses cycles', () => {
    const { ctx, politics } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const B = politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    const C = politics.createRealm({ cultureId: 1, religionId: 1, name: 'C' });
    const ev = count(ctx, 'vassalageChanged');
    politics.setLiege(B.id, A.id);
    politics.setLiege(C.id, B.id);
    expect(ev).toHaveBeenCalledTimes(2);
    expect(ev).toHaveBeenCalledWith({ realmId: B.id, oldLiegeId: null, newLiegeId: A.id });
    expect(B.liegeId).toBe(A.id);
    expect(A.vassalIds).toEqual([B.id]);
    expect(B.vassalIds).toEqual([C.id]);

    politics.setLiege(A.id, C.id); // cycle
    expect(A.liegeId).toBeNull();
    expect(C.vassalIds).toEqual([]);
    politics.setLiege(A.id, A.id);
    expect(A.liegeId).toBeNull();
    expect(ev).toHaveBeenCalledTimes(2);

    // re-parenting removes from the old liege
    politics.setLiege(C.id, A.id);
    expect(B.vassalIds).toEqual([]);
    expect(A.vassalIds.sort()).toEqual([B.id, C.id].sort());
    politics.setLiege(C.id, null);
    expect(A.vassalIds).toEqual([B.id]);
    expect(C.liegeId).toBeNull();
    // unchanged -> no event
    const n = ev.mock.calls.length;
    politics.setLiege(C.id, null);
    expect(ev.mock.calls.length).toBe(n);
  });
});

describe('destroyRealm', () => {
  it('frees vassals, disbands armies, unseats the ruler and creates successors for leftover land', () => {
    const { ctx, world, politics, addSettlement, military } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const V = politics.createRealm({ cultureId: 1, religionId: 1, name: 'V', liegeId: A.id });
    addSettlement(A.id, { x: 5, y: 5 });
    addSettlement(A.id, { x: 6, y: 6 });
    addSettlement(A.id, { x: 40, y: 40 });
    world.armies.set(900, { id: 900, realmId: A.id } as any);
    const rulerId = A.rulerId!;
    const destroyed = count(ctx, 'realmDestroyed');
    const created = count(ctx, 'realmCreated');
    politics.destroyRealm(A.id, 'test');
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(military.disbandArmy).toHaveBeenCalledWith(900);
    expect(military.removeFromWars).toHaveBeenCalledWith(A.id);
    expect(V.liegeId).toBeNull();
    expect(A.vassalIds).toEqual([]);
    expect(A.destroyedTick).not.toBeNull();
    expect(A.rulerId).toBeNull();
    const ruler = world.characters.get(rulerId)!;
    expect(ruler.rulerOf).toBeNull();
    expect(ruler.claims).toContain(A.id);
    expect(ruler.role).toBe('wanderer');
    expect(created.mock.calls.length).toBe(2); // two geographic clusters
    for (const s of world.settlements.values()) {
      const r = world.realms.get(s.realmId)!;
      expect(r.destroyedTick).toBeNull();
      expect(r.settlementIds).toContain(s.id);
    }
    // calling again is harmless
    politics.destroyRealm(A.id, 'again');
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it('passes land and vassals to the absorber', () => {
    const { world, politics, addSettlement } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const B = politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    const V = politics.createRealm({ cultureId: 1, religionId: 1, name: 'V', liegeId: A.id });
    addSettlement(B.id);
    const s = addSettlement(A.id);
    politics.destroyRealm(A.id, 'conquered', B.id);
    expect(world.settlements.get(s.id)!.realmId).toBe(B.id);
    expect(V.liegeId).toBe(B.id);
    expect(B.vassalIds).toContain(V.id);
  });
});

describe('rank', () => {
  it('rankForSize thresholds with hysteresis', () => {
    expect(rankForSize(1, 100)).toBe(0);
    expect(rankForSize(3, 100)).toBe(1);
    expect(rankForSize(1, 1500)).toBe(1);
    expect(rankForSize(6, 0)).toBe(2);
    expect(rankForSize(1, 8000)).toBe(2);
    expect(rankForSize(12, 0)).toBe(3);
    expect(rankForSize(30, 0)).toBe(4);
    expect(rankForSize(1, 120000)).toBe(4);
    expect(rankForSize(10, 0, 0.8)).toBe(3);
    expect(rankForSize(9, 0, 0.8)).toBe(2);
  });

  function realmWith(n: number, pop = 300) {
    const k = mkGame();
    const r = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'X' });
    for (let i = 0; i < n; i++) k.addSettlement(r.id, { pop });
    return { ...k, r };
  }
  function runMonth(k: ReturnType<typeof realmWith>) {
    for (let i = 0; i < 30; i++) k.game.step();
  }

  it('promotes by settlement count and population, chronicling kingdoms and empires', () => {
    for (const [n, pop, rank] of [
      [1, 300, 0],
      [3, 300, 1],
      [6, 300, 2],
      [12, 300, 3],
      [30, 300, 4],
      [1, 1600, 1],
    ] as [number, number, number][]) {
      const k = realmWith(n, pop);
      runMonth(k);
      expect(k.r.rank).toBe(rank);
    }
    const k = realmWith(12);
    runMonth(k);
    const e = k.world.chronicle.find((c) => /kingdom/.test(c.text));
    expect(e?.importance).toBe(2);
    const k2 = realmWith(30);
    runMonth(k2);
    expect(k2.world.chronicle.some((c) => c.importance === 3 && /imperial/.test(c.text))).toBe(true);
  });

  it('demotes only below the hysteresis band', () => {
    const k = realmWith(10);
    k.r.rank = 3;
    runMonth(k);
    expect(k.r.rank).toBe(3);
    k.world.settlements.forEach((s, id) => {
      if (k.r.settlementIds.length > 9) {
        k.r.settlementIds = k.r.settlementIds.filter((x) => x !== id);
        k.world.settlements.delete(id);
      }
    });
    runMonth(k);
    expect(k.r.rank).toBe(2);
  });
});

describe('monthly upkeep', () => {
  it('collects taxes, pays army upkeep and vassal shares', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const V = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'V', liegeId: A.id });
    k.addSettlement(A.id, { taxIncome: 10 });
    k.addSettlement(V.id, { taxIncome: 10 });
    k.world.armies.set(1, { id: 1, realmId: A.id, soldiers: 100 } as any);
    A.treasury = 0;
    V.treasury = 0;
    for (let i = 0; i < 30; i++) k.game.step();
    // tribal: rate 0.6 -> gross 6 each; vassal pays 10% (centralisation 0) of 6
    expect(V.income).toBeCloseTo(6 - 0.6, 5);
    expect(A.income).toBeCloseTo(6 + 0.6 - 3, 5);
    expect(V.treasury).toBeCloseTo(5.4, 5);
    expect(A.treasury).toBeCloseTo(3.6, 5);
  });

  it('keeps the capital valid and rebuilds a missing ruler', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const s1 = k.addSettlement(A.id, { pop: 100 });
    const s2 = k.addSettlement(A.id, { pop: 900 });
    A.capitalId = 9999;
    A.rulerId = null;
    for (let i = 0; i < 30; i++) k.game.step();
    expect(A.capitalId).toBe(s2.id);
    expect(A.rulerId).not.toBeNull();
    void s1;
  });

  it('re-syncs culture and faith to the ruler', () => {
    const k = mkGame();
    k.world.cultures.set(7, mkCulture(7));
    k.world.religions.set(7, { ...k.world.religions.get(1)!, id: 7 });
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    k.addSettlement(A.id);
    const ruler = k.world.characters.get(A.rulerId!)!;
    ruler.cultureId = 7;
    ruler.religionId = 7;
    for (let i = 0; i < 30; i++) k.game.step();
    expect(A.cultureId).toBe(7);
    expect(A.religionId).toBe(7);
  });
});

describe('diplomacy basics', () => {
  it('relation is created on demand; opinion is clamped; alliances symmetric', () => {
    const { politics } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const B = politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    expect(A.relations[B.id]).toBeUndefined();
    const rel = politics.relation(A.id, B.id);
    expect(rel.alliance).toBe(false);
    expect(A.relations[B.id]).toBe(rel);
    politics.addOpinion(A.id, B.id, 500);
    expect(politics.relation(B.id, A.id).opinion).toBe(100);
    expect(politics.opinion(A.id, B.id)).toBeLessThanOrEqual(100);
    politics.setAlliance(A.id, B.id, true);
    expect(politics.alliesOf(A.id)).toEqual([B.id]);
    expect(politics.alliesOf(B.id)).toEqual([A.id]);
    politics.setAlliance(A.id, B.id, false);
    expect(politics.alliesOf(A.id)).toEqual([]);
  });

  it('marriage between two courts adds ties in both records', () => {
    const { ctx, politics, addChar } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const B = politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    const a = addChar({ realmId: A.id });
    const b = addChar({ realmId: B.id, sex: 'f' });
    ctx.events.emit('characterMarried', { aId: a.id, bId: b.id });
    expect(politics.relation(A.id, B.id).marriageTies).toBe(1);
    expect(politics.relation(B.id, A.id).marriageTies).toBe(1);
  });

  it('claims are recorded once and not on own land', () => {
    const { politics, addSettlement } = mkGame();
    const A = politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const B = politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    const own = addSettlement(A.id);
    const theirs = addSettlement(B.id);
    politics.addClaim(A.id, own.id);
    politics.addClaim(A.id, theirs.id);
    politics.addClaim(A.id, theirs.id);
    expect(A.claims).toEqual([theirs.id]);
  });
});

void years;
void ({} as Id);

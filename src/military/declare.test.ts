import { describe, expect, it } from 'vitest';
import type { CasusBelli } from '../core/types';
import { makeRealm, makeSettlement, setup } from './testkit';

const cb = (kind: CasusBelli['kind'], targets: number[] = []): CasusBelli => ({ kind, targetSettlementIds: targets, claimantId: null });

describe('chronicle importance', () => {
  const declared = (k: ReturnType<typeof setup>) => k.world.chronicle.filter((e) => e.category === 'war').map((e) => e.importance);

  it('is routine for small realms, notable when a principality is involved, world-shaking only between kingdoms', () => {
    const small = setup();
    makeRealm(small.world, 1, 'Avaria', { rank: 1 });
    makeRealm(small.world, 2, 'Zulhai', { rank: 0 });
    small.mil.declareWar(1, 2, cb('conquest'));
    expect(declared(small)).toEqual([1]);

    const mid = setup();
    makeRealm(mid.world, 1, 'Avaria').rank = 2;
    makeRealm(mid.world, 2, 'Zulhai', { rank: 0 });
    mid.mil.declareWar(1, 2, cb('claim'));
    expect(declared(mid)).toEqual([2]);

    const raid = setup();
    makeRealm(raid.world, 1, 'Avaria').rank = 2;
    makeRealm(raid.world, 2, 'Zulhai', { rank: 0 });
    raid.mil.declareWar(1, 2, cb('raid'));
    expect(declared(raid)).toEqual([1]);

    const big = setup();
    makeRealm(big.world, 1, 'Avaria').rank = 3;
    makeRealm(big.world, 2, 'Zulhai').rank = 3;
    big.mil.declareWar(1, 2, cb('claim'));
    expect(declared(big)).toEqual([3]);
  });
});

describe('declareWar', () => {
  it('rejects missing, destroyed, same and duplicate wars', () => {
    const k = setup();
    const a = makeRealm(k.world, 1, 'Avaria');
    const b = makeRealm(k.world, 2, 'Zulhai');
    makeSettlement(k.world, a, 11, 10, 10);
    makeSettlement(k.world, b, 12, 30, 30);
    expect(k.mil.declareWar(1, 1, cb('conquest'))).toBeNull();
    expect(k.mil.declareWar(1, 99, cb('conquest'))).toBeNull();
    const war = k.mil.declareWar(1, 2, cb('conquest', [12]));
    expect(war).not.toBeNull();
    expect(k.mil.declareWar(1, 2, cb('conquest'))).toBeNull();
    expect(k.mil.declareWar(2, 1, cb('conquest'))).toBeNull();
    expect(a.warIds).toContain(war!.id);
    expect(b.warIds).toContain(war!.id);
    expect(k.mil.areAtWar(1, 2)).toBe(true);
    expect(k.mil.sideOf(war!.id, 1)).toBe('attacker');
    expect(k.mil.sideOf(war!.id, 2)).toBe('defender');
    expect(k.mil.warsOf(1)).toHaveLength(1);
    expect(war!.name).toBe('Avarian Conquest of Town12');
    expect(k.events.warDeclared).toEqual([war!.id]);
    b.destroyedTick = 5;
    expect(k.mil.declareWar(1, 2, cb('conquest'))).toBeNull();
  });

  it('respects truces except for exempt casus belli', () => {
    const k = setup();
    const a = makeRealm(k.world, 1, 'Avaria');
    makeRealm(k.world, 2, 'Zulhai');
    k.game.ctx.api.politics.relation(2, 1).truceUntil = 5000;
    expect(k.mil.declareWar(1, 2, cb('conquest'))).toBeNull();
    expect(k.mil.declareWar(1, 2, cb('holy_war'))).toBeNull();
    const w = k.mil.declareWar(1, 2, cb('divine'));
    expect(w).not.toBeNull();
    expect(a.warIds).toHaveLength(1);
  });

  it('forbids attacking within the realm tree except independence / revolt / civil war', () => {
    const k = setup();
    const liege = makeRealm(k.world, 1, 'Avaria', { vassalIds: [2] });
    const vassal = makeRealm(k.world, 2, 'Karesh', { liegeId: 1 });
    makeSettlement(k.world, liege, 11, 10, 10);
    makeSettlement(k.world, vassal, 12, 20, 10);
    expect(k.mil.declareWar(1, 2, cb('conquest'))).toBeNull();
    expect(k.mil.declareWar(2, 1, cb('conquest'))).toBeNull();
    const w = k.mil.declareWar(2, 1, cb('independence'));
    expect(w).not.toBeNull();
    expect(w!.name).toBe('Karesh War of Independence');
    // the rebelling vassal fights on the attacker side only
    expect(w!.attackers).toEqual([2]);
    expect(w!.defenders).toEqual([1]);
  });

  it('builds sides from vassals and allies, skipping dual allies', () => {
    const k = setup();
    const a = makeRealm(k.world, 1, 'Avaria', { vassalIds: [3] });
    const d = makeRealm(k.world, 2, 'Zulhai', { vassalIds: [4] });
    makeRealm(k.world, 3, 'Avassal', { liegeId: 1 });
    makeRealm(k.world, 4, 'Zvassal', { liegeId: 2 });
    makeRealm(k.world, 5, 'DefAlly');
    makeRealm(k.world, 6, 'AttAlly');
    makeRealm(k.world, 7, 'BothAlly');
    makeRealm(k.world, 8, 'Vassalised', { liegeId: 5 }); // not independent: must not be pulled in as an ally itself
    k.allies.set(2, [5, 7, 8]);
    k.allies.set(1, [6, 7, 2]);
    const w = k.mil.declareWar(1, 2, cb('conquest'))!;
    expect(w.attackers.sort()).toEqual([1, 3, 6]);
    expect(w.defenders.sort()).toEqual([2, 4, 5, 7]);
    for (const id of [...w.attackers, ...w.defenders]) expect(k.world.realms.get(id)!.warIds).toContain(w.id);
    expect(a.warIds).toHaveLength(1);
    expect(d.warIds).toHaveLength(1);
    expect(k.world.realms.get(8)!.warIds).toHaveLength(0);
    // vassal at war through its liege
    expect(k.mil.areAtWar(3, 4)).toBe(true);
    expect(k.mil.areAtWar(6, 5)).toBe(true);
    expect(k.mil.areAtWar(6, 3)).toBe(false);
  });

  it('numbers repeat wars between the same pair', () => {
    const k = setup();
    makeRealm(k.world, 1, 'Avaria');
    makeRealm(k.world, 2, 'Zulhai');
    const w1 = k.mil.declareWar(1, 2, cb('subjugation'))!;
    expect(w1.name).toBe('Avarian Subjugation of Zulhai');
    k.mil.endWar(w1.id, 'white_peace');
    k.world.realms.get(1)!.relations[2].truceUntil = 0;
    k.world.realms.get(2)!.relations[1].truceUntil = 0;
    const w2 = k.mil.declareWar(2, 1, cb('conquest'))!;
    expect(w2.name.startsWith('Second ')).toBe(true);
    const w3 = k.mil.declareWar(1, 2, cb('revolt'));
    expect(w3).toBeNull(); // already at war
  });

  it('names holy wars, revolts and civil wars', () => {
    const k = setup();
    makeRealm(k.world, 1, 'Avaria', { religionId: 9 });
    makeRealm(k.world, 2, 'Zul');
    k.world.religions.set(9, { id: 9, adherent: 'Solari' } as any);
    expect(k.mil.declareWar(1, 2, cb('holy_war'))!.name).toBe('Holy War of the Solari against Zul');
    const k2 = setup();
    const rebels = makeRealm(k2.world, 1, 'Mirhold Rebels', { landless: true });
    const owner = makeRealm(k2.world, 2, 'Zulhai');
    makeSettlement(k2.world, owner, 20, 10, 10, { name: 'Mirhold' });
    expect(rebels.landless).toBe(true);
    expect(k2.mil.declareWar(1, 2, cb('revolt', [20]))!.name).toBe('Revolt of Mirhold');
    const k3 = setup();
    makeRealm(k3.world, 1, 'Pretenders');
    makeRealm(k3.world, 2, 'Avaria');
    expect(k3.mil.declareWar(1, 2, cb('civil_war'))!.name).toBe('War of the Avarian Succession');
  });
});

import { describe, expect, it } from 'vitest';
import type { CasusBelli } from '../core/types';
import { makeCharacter, makeRealm, makeSettlement, setup, type Kit } from './testkit';

const cb = (kind: CasusBelli['kind'], targets: number[] = [], claimantId: number | null = null): CasusBelli => ({
  kind,
  targetSettlementIds: targets,
  claimantId,
});

function twoRealms(k: Kit, attMan = 100, defMan = 100) {
  const a = makeRealm(k.world, 1, 'Avaria');
  const d = makeRealm(k.world, 2, 'Zulhai');
  const as = [makeSettlement(k.world, a, 11, 10, 10, { manpower: attMan }), makeSettlement(k.world, a, 12, 12, 12, { manpower: attMan })];
  const ds = [
    makeSettlement(k.world, d, 21, 30, 30, { manpower: defMan }),
    makeSettlement(k.world, d, 22, 33, 30, { manpower: defMan }),
    makeSettlement(k.world, d, 23, 30, 34, { manpower: defMan }),
    makeSettlement(k.world, d, 24, 34, 34, { manpower: defMan }),
  ];
  return { a, d, as, ds };
}

describe('armies and levies', () => {
  it('levies draw manpower, and disbanding returns survivors capped at max', () => {
    const k = setup();
    const { a, as } = twoRealms(k);
    const before = as.map((s) => s.manpower);
    k.commanders.set(1, 500);
    makeCharacter(k.world, 500, 1, 14);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const armies = [...k.world.armies.values()].filter((x) => x.realmId === 1);
    expect(armies.length).toBeGreaterThanOrEqual(1);
    expect(armies.length).toBeLessThanOrEqual(3);
    const soldiers = armies.reduce((n, x) => n + x.soldiers, 0);
    expect(soldiers).toBeGreaterThan(100);
    expect(soldiers).toBeLessThanOrEqual(before[0] + before[1]);
    for (const s of as) expect(s.manpower).toBeLessThan(60);
    expect(armies[0].warId).toBe(war.id);
    expect(armies[0].name).toBe('Host of Avaria');
    expect(Object.keys(armies[0].ext.homes).length).toBeGreaterThan(0);
    expect(armies[0].leaderId).toBe(500);
    expect(k.world.characters.get(500)!.armyId).toBe(armies[0].id);
    expect(armies[0].quality).toBeGreaterThan(1);
    // kill some, then disband
    k.mil.damageArmy(armies[0].id, 20, 'test');
    expect(k.calls.popLoss.reduce((n, p) => n + p.n, 0)).toBe(20);
    as[0].manpowerMax = 1000;
    as[1].manpowerMax = 1000;
    const total = as[0].manpower + as[1].manpower;
    for (const x of armies) k.mil.disbandArmy(x.id);
    expect(as[0].manpower + as[1].manpower).toBeGreaterThan(total + soldiers - 25);
    expect(as[0].manpower + as[1].manpower).toBeLessThanOrEqual(before[0] + before[1] - 20 + 1);
    expect(k.world.characters.get(500)!.armyId).toBeNull();
    expect(a.warIds).toContain(war.id);
  });

  it('manpower never exceeds manpowerMax on return', () => {
    const k = setup();
    const { as } = twoRealms(k);
    k.mil.declareWar(1, 2, cb('conquest'));
    for (const s of as) s.manpower = s.manpowerMax; // regenerated meanwhile
    for (const a of [...k.world.armies.values()]) k.mil.disbandArmy(a.id);
    for (const s of as) expect(s.manpower).toBeLessThanOrEqual(s.manpowerMax);
  });

  it('damageArmy destroys at zero, attributes deaths to homes and frees the leader', () => {
    const k = setup();
    twoRealms(k);
    makeCharacter(k.world, 501, 1);
    const army = k.mil.spawnArmy({ realmId: 1, x: 15, y: 15, soldiers: 100, homeSettlementId: 11, leaderId: 501 });
    army.ext.homes = { 11: 60, 12: 40 };
    const deaths = k.mil.damageArmy(army.id, 1000, 'test');
    expect(deaths).toBe(100);
    expect(k.world.armies.has(army.id)).toBe(false);
    const by = (id: number) => k.calls.popLoss.filter((p) => p.sid === id).reduce((n, p) => n + p.n, 0);
    expect(by(11)).toBe(60);
    expect(by(12)).toBe(40);
    expect(k.world.characters.get(501)!.armyId).toBeNull();
    expect(k.mil.damageArmy(army.id, 5, 'x')).toBe(0);
  });

  it('no armies remain for realms at peace', () => {
    const k = setup();
    twoRealms(k);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    expect(k.world.armies.size).toBeGreaterThan(0);
    k.mil.endWar(war.id, 'white_peace');
    expect(k.world.armies.size).toBe(0);
    // a stray levy without a war gets cleaned up
    k.mil.spawnArmy({ realmId: 1, x: 12, y: 12, soldiers: 200, homeSettlementId: 11 });
    k.run(31);
    expect(k.world.armies.size).toBe(0);
  });
});

describe('battles', () => {
  it('hostile armies meet, fight, loser retreats with casualties attributed to homes', () => {
    const k = setup();
    const { as, ds } = twoRealms(k, 0, 0);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    expect(k.world.armies.size).toBe(0);
    const big = k.mil.spawnArmy({ realmId: 1, x: 28, y: 28, soldiers: 1200, homeSettlementId: 11, warId: war.id });
    const small = k.mil.spawnArmy({ realmId: 2, x: 29, y: 28, soldiers: 500, homeSettlementId: 21, warId: war.id });
    big.ext.homes = { 11: 700, 12: 500 };
    small.ext.homes = { 21: 500 };
    const pop0 = [as[0].pop, as[1].pop, ds[0].pop];
    const start = k.world.tick;
    let sawFighting = false;
    for (let i = 0; i < 40 && war.battles.length === 0; i++) {
      k.run(1);
      if (small.state === 'fighting' && big.state === 'fighting') sawFighting = true;
    }
    expect(sawFighting).toBe(true);
    expect(war.battles).toHaveLength(1);
    const rec = war.battles[0];
    expect(rec.winner).toBe('attacker');
    expect(rec.name).toBe('Battle of Town21');
    expect(rec.attackerLosses).toBeGreaterThan(0);
    expect(rec.defenderLosses).toBeGreaterThan(rec.attackerLosses);
    expect(rec.tick).toBeGreaterThan(start);
    expect(k.events.battle).toBe(1);
    expect(war.warScore).toBeGreaterThan(0);
    expect(war.defenderCasualties).toBe(rec.defenderLosses);
    expect(war.attackerCasualties).toBe(rec.attackerLosses);
    const survivor = k.world.armies.get(small.id);
    if (survivor) {
      expect(survivor.state).toBe('retreating');
      expect(survivor.soldiers).toBeLessThan(500);
    }
    expect(big.state).not.toBe('fighting');
    expect(big.soldiers).toBeLessThan(1200);
    expect(ds[0].pop).toBeLessThan(pop0[2]);
    expect(as[0].pop + as[1].pop).toBeLessThan(pop0[0] + pop0[1]);
    const lostHome = k.calls.popLoss.filter((p) => p.sid === 21).reduce((n, p) => n + p.n, 0);
    expect(lostHome).toBe(rec.defenderLosses);
  });

  it('armies at sea do not fight', () => {
    const k = setup();
    twoRealms(k, 0, 0);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const a = k.mil.spawnArmy({ realmId: 1, x: 1, y: 1, soldiers: 800, homeSettlementId: 11, warId: war.id });
    const b = k.mil.spawnArmy({ realmId: 2, x: 2, y: 1, soldiers: 800, homeSettlementId: 21, warId: war.id });
    a.embarked = b.embarked = true;
    k.game.step();
    expect(a.state).not.toBe('fighting');
    expect(war.battles).toHaveLength(0);
  });
});

describe('sieges', () => {
  it('walks to an enemy settlement, besieges, occupies and sacks it', () => {
    const k = setup();
    const { ds } = twoRealms(k, 0, 0);
    ds[0].wealth = 1000;
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const army = k.mil.spawnArmy({ realmId: 1, x: 22, y: 22, soldiers: 1500, homeSettlementId: 11, warId: war.id });
    let sawSiege = false;
    let occupied: number | null = null;
    for (let i = 0; i < 200 && occupied === null; i++) {
      k.run(1);
      if (army.state === 'sieging') {
        sawSiege = true;
        const target = k.world.settlements.get(army.targetSettlementId!)!;
        expect(target.siegedBy).toBe(army.id);
      }
      for (const s of ds) if (s.occupiedBy !== null) occupied = s.id;
    }
    expect(sawSiege).toBe(true);
    expect(occupied).not.toBeNull();
    const s = k.world.settlements.get(occupied!)!;
    expect(s.occupiedBy).toBe(1);
    expect(s.siegedBy).toBeNull();
    expect(k.calls.damageArea.some((c) => c.cause === 'sack' && c.x === s.x)).toBe(true);
    expect(s.wealth).toBeLessThan(s.id === 21 ? 1000 : 200);
    expect(k.world.realms.get(1)!.treasury).toBeGreaterThan(100);
    expect(army.state).not.toBe('sieging');
    expect(k.world.wars.get(war.id)!.warScore).toBeGreaterThan(0);
  });

  it('forts make sieges take much longer', () => {
    const times: number[] = [];
    for (const fort of [0, 4]) {
      const k = setup();
      const { ds } = twoRealms(k, 0, 0);
      ds[0].fortLevel = fort;
      ds[0].garrison = 60;
      const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
      const army = k.mil.spawnArmy({ realmId: 1, x: 31, y: 30, soldiers: 1500, homeSettlementId: 11, warId: war.id });
      army.targetSettlementId = 21;
      ax(army).intent = 'siege';
      let n = 0;
      army.state = 'marching';
      for (; n < 400 && ds[0].occupiedBy === null; n++) k.run(1);
      times.push(n);
    }
    expect(times[0]).toBeLessThan(25);
    expect(times[1]).toBeGreaterThan(times[0] * 3);
  });

  it('raid wars loot but do not occupy', () => {
    const k = setup();
    const { ds } = twoRealms(k, 0, 0);
    ds[0].wealth = 800;
    const war = k.mil.declareWar(1, 2, cb('raid', [21]))!;
    k.mil.spawnArmy({ realmId: 1, x: 28, y: 29, soldiers: 800, homeSettlementId: 11, warId: war.id });
    for (let i = 0; i < 120 && war.endTick === null; i++) k.run(1);
    expect(ds[0].wealth).toBeLessThan(500);
    expect(ds.every((s) => s.occupiedBy === null)).toBe(true);
    k.run(40);
    expect(war.endTick).not.toBeNull();
    expect(war.result).toBe('attacker');
  });
});

describe('war lifecycle', () => {
  it('a strong attacker beats a weak defender and endWar enforces the outcome', () => {
    const k = setup();
    const { a, d, ds } = twoRealms(k, 500, 25);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21, 22]))!;
    for (let i = 0; i < 360 * 8 && war.endTick === null; i++) k.run(1);
    expect(war.endTick).not.toBeNull();
    expect(war.result).toBe('attacker');
    expect(k.events.warEnded).toEqual([war.id]);
    const moved = k.calls.transfer.map((t) => t.sid);
    expect(moved).toContain(21);
    expect(moved).toContain(22);
    expect(k.calls.transfer.length).toBeLessThanOrEqual(3);
    expect(k.calls.transfer.every((t) => t.to === 1 && t.reason === 'conquest')).toBe(true);
    for (const rel of [a.relations[2], d.relations[1]]) {
      expect(rel.truceUntil).toBeGreaterThan(k.world.tick + 4 * 360);
      expect(rel.lastWarTick).toBe(war.endTick);
    }
    expect(a.warIds).toHaveLength(0);
    expect(d.warIds).toHaveLength(0);
    for (const s of k.world.settlements.values()) {
      expect(s.occupiedBy).toBeNull();
      expect(s.siegedBy).toBeNull();
    }
    expect(k.world.armies.size).toBe(0);
    expect(war.battles.length).toBeLessThanOrEqual(5);
    expect(ds.length).toBe(4);
    expect(k.world.chronicle.some((c) => c.text.includes('ends in victory for Avaria') && c.text.includes('cedes'))).toBe(true);
    // a second declaration is blocked by the truce
    expect(k.mil.declareWar(1, 2, cb('conquest'))).toBeNull();
    // endWar is idempotent
    k.mil.endWar(war.id, 'defender');
    expect(k.events.warEnded).toHaveLength(1);
  });

  it('annexes a realm with two or fewer settlements entirely', () => {
    const k = setup();
    const a = makeRealm(k.world, 1, 'Avaria');
    const d = makeRealm(k.world, 2, 'Zul');
    makeSettlement(k.world, a, 11, 10, 10);
    makeSettlement(k.world, d, 21, 30, 30);
    makeSettlement(k.world, d, 22, 33, 30);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    k.mil.endWar(war.id, 'attacker');
    expect(k.calls.transfer.map((t) => t.sid).sort()).toEqual([21, 22]);
    expect(d.destroyedTick).not.toBeNull();
    expect(a.warIds).toHaveLength(0);
  });

  it('caps transfers at 3 (5 for holy wars) and includes occupied towns', () => {
    const k = setup();
    const { ds } = twoRealms(k);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const ms = (k.world.ext.military as any);
    for (const s of ds) {
      s.occupiedBy = 1;
      ms.occ[s.id] = { warId: war.id, by: 1, tick: 0, garrison: 10 };
    }
    k.mil.endWar(war.id, 'attacker');
    expect(k.calls.transfer).toHaveLength(3);
    expect(k.calls.transfer[0].sid).toBe(21);
    expect(ds.every((s) => s.occupiedBy === null)).toBe(true);
  });

  it('subjugation, independence, civil war and revolt call the right politics functions', () => {
    // subjugation
    let k = setup();
    twoRealms(k);
    k.mil.endWar(k.mil.declareWar(1, 2, cb('subjugation'))!.id, 'attacker');
    expect(k.calls.setLiege).toEqual([{ vassal: 2, liege: 1 }]);
    expect(k.calls.transfer).toHaveLength(0);

    // independence
    k = setup();
    const liege = makeRealm(k.world, 1, 'Avaria', { vassalIds: [2] });
    const vassal = makeRealm(k.world, 2, 'Karesh', { liegeId: 1 });
    makeSettlement(k.world, liege, 11, 10, 10);
    makeSettlement(k.world, vassal, 12, 30, 30);
    const iw = k.mil.declareWar(2, 1, cb('independence'))!;
    k.mil.endWar(iw.id, 'attacker');
    expect(k.calls.setLiege).toEqual([{ vassal: 2, liege: null }]);

    // independence defeat: nothing changes
    k = setup();
    makeRealm(k.world, 1, 'Avaria', { vassalIds: [2] });
    makeRealm(k.world, 2, 'Karesh', { liegeId: 1 });
    const iw2 = k.mil.declareWar(2, 1, cb('independence'))!;
    k.mil.endWar(iw2.id, 'defender');
    expect(k.calls.setLiege).toHaveLength(0);
    expect(k.calls.destroyRealm).toHaveLength(0);

    // civil war
    k = setup();
    twoRealms(k);
    makeCharacter(k.world, 700, 1);
    k.mil.endWar(k.mil.declareWar(1, 2, cb('civil_war', [], 700))!.id, 'attacker');
    expect(k.calls.setRuler).toEqual([{ realm: 2, ch: 700, reason: 'civil war' }]);

    // revolt: rebels receive the targets
    k = setup();
    const rebels = makeRealm(k.world, 1, 'Mirhold Rebels', { landless: true });
    const owner = makeRealm(k.world, 2, 'Zulhai');
    makeSettlement(k.world, owner, 20, 10, 10, { name: 'Mirhold' });
    makeSettlement(k.world, owner, 21, 30, 30);
    makeSettlement(k.world, owner, 22, 32, 30);
    makeSettlement(k.world, owner, 23, 34, 30);
    const rw = k.mil.declareWar(1, 2, cb('revolt', [20]))!;
    k.mil.endWar(rw.id, 'attacker');
    expect(k.calls.transfer).toEqual([{ sid: 20, to: 1, reason: 'revolt' }]);
    expect(rebels.warIds).toHaveLength(0);

    // revolt crushed: the landless rebels are destroyed
    k = setup();
    makeRealm(k.world, 1, 'Mirhold Rebels', { landless: true });
    const owner2 = makeRealm(k.world, 2, 'Zulhai');
    makeSettlement(k.world, owner2, 20, 10, 10, { name: 'Mirhold' });
    const rw2 = k.mil.declareWar(1, 2, cb('revolt', [20]))!;
    k.mil.endWar(rw2.id, 'defender');
    expect(k.calls.destroyRealm.map((c) => c.realm)).toEqual([1]);
    expect(k.world.realms.get(1)!.warIds).toHaveLength(0);
  });

  it('raid / revenge / defender victory move gold and prestige', () => {
    const k = setup();
    const { a, d } = twoRealms(k);
    d.treasury = 400;
    const w = k.mil.declareWar(1, 2, cb('raid'))!;
    k.mil.endWar(w.id, 'attacker');
    expect(a.treasury).toBe(200);
    expect(d.treasury).toBe(300);
    expect(k.calls.transfer).toHaveLength(0);
    a.relations[2].truceUntil = 0;
    d.relations[1].truceUntil = 0;
    a.treasury = 1000;
    const w2 = k.mil.declareWar(1, 2, cb('conquest'))!;
    const dTre = d.treasury;
    k.mil.endWar(w2.id, 'defender');
    expect(d.treasury).toBeGreaterThan(dTre);
    expect(a.treasury).toBeLessThan(1000);
  });

  it('removeFromWars ends wars whose leader vanished', () => {
    const k = setup();
    twoRealms(k);
    makeRealm(k.world, 5, 'DefAlly');
    makeRealm(k.world, 6, 'AttAlly');
    k.allies.set(2, [5]);
    k.allies.set(1, [6]);
    const w = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    expect(k.world.armies.size).toBeGreaterThan(0);
    // ally drops out: war continues
    k.mil.removeFromWars(5);
    expect(w.endTick).toBeNull();
    expect(w.defenders).toEqual([2]);
    expect(k.world.realms.get(5)!.warIds).toHaveLength(0);
    // defending leader destroyed: attacker wins
    k.mil.removeFromWars(2);
    expect(w.endTick).not.toBeNull();
    expect(w.result).toBe('attacker');
    expect(k.events.warEnded).toEqual([w.id]);
    expect(k.world.realms.get(1)!.warIds).toHaveLength(0);
    expect([...k.world.armies.values()].some((a) => a.realmId === 2)).toBe(false);
    expect(k.world.armies.size).toBe(0);
  });

  it('reacts to realmDestroyed events', () => {
    const k = setup();
    twoRealms(k);
    const w = k.mil.declareWar(1, 2, cb('conquest'))!;
    k.game.ctx.events.emit('realmDestroyed', { realmId: 1, reason: 'test', absorbedById: null });
    expect(w.result).toBe('defender');
    expect(k.world.armies.size).toBe(0);
  });

  it('drops sieges and targets when a settlement is destroyed; clears leader on death', () => {
    const k = setup();
    twoRealms(k, 0, 0);
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    makeCharacter(k.world, 502, 1);
    const army = k.mil.spawnArmy({ realmId: 1, x: 30, y: 30, soldiers: 500, homeSettlementId: 11, warId: war.id, leaderId: 502 });
    army.targetSettlementId = 21;
    army.state = 'sieging';
    k.world.settlements.get(21)!.siegedBy = army.id;
    k.game.ctx.events.emit('settlementDestroyed', { settlementId: 21, realmId: 2, cause: 'test', x: 30, y: 30 });
    expect(army.targetSettlementId).toBeNull();
    expect(army.state).toBe('idle');
    expect(war.cb.targetSettlementIds).toEqual([]);
    k.commanders.set(1, 503);
    makeCharacter(k.world, 503, 1);
    k.world.characters.get(502)!.deathTick = k.world.tick;
    k.game.ctx.events.emit('characterDied', { characterId: 502, cause: 'illness', killerId: null });
    expect(army.leaderId).toBe(503);
  });
});

describe('performance', () => {
  it('80 armies across 15 wars stay cheap', () => {
    const k = setup();
    const n = 30;
    for (let i = 0; i < n; i++) {
      const r = makeRealm(k.world, 100 + i, `R${i}`);
      const x = 4 + (i % 6) * 7;
      const y = 4 + Math.floor(i / 6) * 8;
      makeSettlement(k.world, r, 200 + i * 2, x, y, { manpower: 300, manpowerMax: 400 });
      makeSettlement(k.world, r, 201 + i * 2, x + 2, y + 2, { manpower: 300, manpowerMax: 400 });
    }
    for (let i = 0; i < 15; i++) k.mil.declareWar(100 + i, 115 + i, cb('conquest', [200 + (15 + i) * 2]));
    for (let i = 0; k.world.armies.size < 80 && i < 400; i++) {
      const rid = 100 + (i % n);
      k.mil.spawnArmy({ realmId: rid, x: 4 + (i % 40), y: 4 + ((i * 7) % 40), soldiers: 200, homeSettlementId: 200 + (i % n) * 2 });
    }
    k.run(10);
    const sys = k.game.systems.find((x) => x.id === 'military')!;
    let total = 0;
    for (let i = 0; i < 360; i++) {
      k.game.world.tick++;
      const t0 = performance.now();
      sys.daily!(k.world);
      if (k.world.tick % 30 === 0) sys.monthly!(k.world);
      total += performance.now() - t0;
    }
    const per = total / 360;
    console.log(`military: ${k.world.armies.size} armies, ${per.toFixed(3)} ms/tick (military system only)`);
    // field battles are real tactical simulations now (this stress test has several going at once);
    // a normal game averages a few hundredths of a millisecond
    expect(per).toBeLessThan(4); // wall clock: leaves room for other test files running in parallel
  });
});

import { ax } from './mil';

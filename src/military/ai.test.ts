import { describe, expect, it } from 'vitest';
import { Biome } from '../core/constants';
import type { CasusBelli } from '../core/types';
import { makeRealm, makeSettlement, setup } from './testkit';

const cb = (kind: CasusBelli['kind'], targets: number[] = []): CasusBelli => ({ kind, targetSettlementIds: targets, claimantId: null });

describe('army AI', () => {
  it('liberates an occupied friendly settlement when its owner army arrives unopposed', () => {
    const k = setup();
    const a = makeRealm(k.world, 1, 'Avaria');
    const d = makeRealm(k.world, 2, 'Zulhai');
    makeSettlement(k.world, a, 11, 10, 10, { manpower: 0 });
    const ds = [makeSettlement(k.world, d, 21, 30, 30, { manpower: 0 }), makeSettlement(k.world, d, 22, 25, 30, { manpower: 0 })];
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    ds[0].occupiedBy = 1;
    (k.world.ext.military as any).occ[21] = { warId: war.id, by: 1, tick: 0, garrison: 10 };
    k.mil.spawnArmy({ realmId: 2, x: 27, y: 30, soldiers: 800, homeSettlementId: 22, warId: war.id });
    for (let i = 0; i < 60 && ds[0].occupiedBy !== null; i++) k.run(1);
    expect(ds[0].occupiedBy).toBeNull();
    expect(k.world.chronicle.some((c) => c.text.includes('liberated'))).toBe(true);
  });

  it('crosses water amphibiously when no land path exists', () => {
    const k = setup();
    const w = k.world;
    for (let y = 0; y < w.height_; y++) for (const x of [24, 25]) w.biome[y * w.width + x] = Biome.Ocean;
    const a = makeRealm(w, 1, 'Avaria');
    const d = makeRealm(w, 2, 'Zulhai');
    makeSettlement(w, a, 11, 10, 20, { manpower: 0 });
    const target = makeSettlement(w, d, 21, 36, 20, { manpower: 0 });
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const army = k.mil.spawnArmy({ realmId: 1, x: 20, y: 20, soldiers: 1500, homeSettlementId: 11, warId: war.id });
    let embarked = false;
    for (let i = 0; i < 200 && target.occupiedBy === null; i++) {
      k.run(1);
      if (army.embarked) embarked = true;
    }
    expect(embarked).toBe(true);
    expect(target.occupiedBy).toBe(1);
  });

  it('a badly outnumbered army regroups instead of attacking', () => {
    const k = setup();
    const a = makeRealm(k.world, 1, 'Avaria');
    const d = makeRealm(k.world, 2, 'Zulhai');
    makeSettlement(k.world, a, 11, 10, 10, { manpower: 0 });
    makeSettlement(k.world, d, 21, 30, 30, { manpower: 0 });
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const small = k.mil.spawnArmy({ realmId: 1, x: 20, y: 20, soldiers: 150, homeSettlementId: 11, warId: war.id });
    k.mil.spawnArmy({ realmId: 2, x: 26, y: 20, soldiers: 1500, homeSettlementId: 21, warId: war.id });
    k.run(6);
    // it must be heading toward its own settlement (retreating), not toward the enemy
    expect(small.state === 'retreating' || small.state === 'idle').toBe(true);
    expect(small.px).toBeLessThanOrEqual(20.5);
  });

  it('a destroyed rebel army ends the revolt in defeat', () => {
    const k = setup();
    const rebels = makeRealm(k.world, 1, 'Mirhold Rebels', { landless: true });
    const owner = makeRealm(k.world, 2, 'Zulhai');
    makeSettlement(k.world, owner, 20, 30, 30, { name: 'Mirhold', manpower: 0 });
    const war = k.mil.declareWar(1, 2, cb('revolt', [20]))!;
    const army = k.mil.spawnArmy({ realmId: 1, x: 28, y: 28, soldiers: 200, isRebel: true, warId: war.id });
    expect(army.name).toBe('Mirhold Rebels');
    k.mil.damageArmy(army.id, 999, 'battle');
    k.run(1);
    expect(war.result).toBe('defender');
    expect(k.calls.destroyRealm.some((c) => c.realm === rebels.id)).toBe(true);
    expect(k.events.warEnded).toEqual([war.id]);
  });

  it('rebels besiege their target settlement', () => {
    const k = setup();
    makeRealm(k.world, 1, 'Mirhold Rebels', { landless: true });
    const owner = makeRealm(k.world, 2, 'Zulhai');
    const t = makeSettlement(k.world, owner, 20, 30, 30, { name: 'Mirhold', manpower: 0 });
    makeSettlement(k.world, owner, 21, 10, 10, { manpower: 0 });
    // rebel army spawned BEFORE the war exists (as politics.triggerRevolt may do)
    const army = k.mil.spawnArmy({ realmId: 1, x: 26, y: 30, soldiers: 600, isRebel: true });
    expect(army.warId).toBeNull();
    const war = k.mil.declareWar(1, 2, cb('revolt', [20]))!;
    expect(army.warId).toBe(war.id);
    let sieged = false;
    for (let i = 0; i < 80 && t.occupiedBy === null; i++) {
      k.run(1);
      if (army.state === 'sieging' && army.targetSettlementId === 20) sieged = true;
    }
    expect(sieged).toBe(true);
    expect(t.occupiedBy).toBe(1);
  });

  it('survives a long multi-war simulation without errors and cleans up', () => {
    const k = setup();
    const n = 12;
    for (let i = 0; i < n; i++) {
      const r = makeRealm(k.world, 100 + i, `R${i}`);
      for (let j = 0; j < 3; j++) {
        makeSettlement(k.world, r, 200 + i * 3 + j, 5 + (i % 4) * 10 + j * 2, 5 + Math.floor(i / 4) * 12 + j, { manpower: 200, manpowerMax: 300 });
      }
    }
    for (let i = 0; i < n; i += 2) k.mil.declareWar(100 + i, 101 + i, cb('conquest', [200 + (i + 1) * 3]));
    k.run(360 * 6);
    for (const w of k.world.wars.values()) {
      if (w.endTick === null) continue;
      expect(w.result).not.toBeNull();
    }
    expect(new Set(k.events.warEnded).size).toBe(k.events.warEnded.length);
    for (const r of k.world.realms.values()) {
      if (r.destroyedTick === null && r.warIds.length === 0) {
        expect([...k.world.armies.values()].filter((a) => a.realmId === r.id)).toHaveLength(0);
      }
    }
  });
});

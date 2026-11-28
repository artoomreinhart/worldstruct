import { describe, expect, it } from 'vitest';
import { years } from '../core/util';
import { mkGame } from './testkit';

describe('revolts', () => {
  it('creates a landless rebel realm, spawns an army and declares a revolt war', () => {
    const k = mkGame();
    const owner = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'Owner' });
    k.addSettlement(owner.id);
    const s = k.addSettlement(owner.id, { pop: 400, manpower: 60, unrest: 90, name: 'Rebeltown' });
    const rebels = k.politics.triggerRevolt(s.id, 'peasant');
    expect(rebels).not.toBeNull();
    expect(rebels!.landless).toBe(true);
    expect(rebels!.settlementIds).toEqual([]);
    expect(rebels!.capitalId).toBe(-1);
    expect(rebels!.rulerId).not.toBeNull();
    expect(k.military.spawnArmy).toHaveBeenCalledTimes(1);
    const a = k.military.spawnArmy.mock.calls[0][0] as any;
    expect(a).toMatchObject({ realmId: rebels!.id, x: s.x, y: s.y, isRebel: true });
    expect(a.soldiers).toBeGreaterThanOrEqual(10);
    expect(k.military.declareWar).toHaveBeenCalledWith(rebels!.id, owner.id, {
      kind: 'revolt',
      targetSettlementIds: [s.id],
      claimantId: null,
    });
    // rate-limited
    expect(k.politics.triggerRevolt(s.id, 'peasant')).toBeNull();
    expect(k.military.declareWar).toHaveBeenCalledTimes(1);
  });

  it('religious and cultural revolts use the settlement faith / culture', () => {
    const k = mkGame();
    k.world.cultures.set(3, { ...k.world.cultures.get(1)!, id: 3 });
    const owner = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'Owner' });
    k.addSettlement(owner.id);
    const s = k.addSettlement(owner.id, { religions: { 2: 1 }, cultures: { 3: 1 }, unrest: 90 });
    const rel = k.politics.triggerRevolt(s.id, 'religious')!;
    expect(rel.religionId).toBe(2);
    expect(rel.cultureId).toBe(1);
    const s2 = k.addSettlement(owner.id, { religions: { 2: 1 }, cultures: { 3: 1 }, unrest: 90 });
    owner.ext.lastRevolt = -1e9;
    const cul = k.politics.triggerRevolt(s2.id, 'cultural')!;
    expect(cul.cultureId).toBe(3);
    expect(cul.religionId).toBe(1);
  });

  it('is cleaned up when the war cannot be declared, and spares single-settlement realms', () => {
    const k = mkGame();
    const owner = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'Owner' });
    const only = k.addSettlement(owner.id);
    expect(k.politics.triggerRevolt(only.id, 'peasant')).toBeNull();
    const s = k.addSettlement(owner.id);
    k.military.declareWar.mockReturnValueOnce(null as any);
    const before = [...k.world.realms.values()].filter((r) => r.destroyedTick === null).length;
    expect(k.politics.triggerRevolt(s.id, 'peasant')).toBeNull();
    expect([...k.world.realms.values()].filter((r) => r.destroyedTick === null).length).toBe(before);
    expect(k.military.disbandArmy).toHaveBeenCalled();
  });

  it('sustained unrest above the threshold triggers a revolt on its own', () => {
    const k = mkGame();
    const owner = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'Owner' });
    k.addSettlement(owner.id);
    const s = k.addSettlement(owner.id, { unrest: 99 });
    for (let d = 0; d < 360 * 3; d++) k.game.step();
    expect(k.military.declareWar.mock.calls.some((c) => (c[2] as any).kind === 'revolt')).toBe(true);
    expect(k.game.errorCount).toBe(0);
    void s;
  });
});

describe('vassals and factions', () => {
  it('a realm above its demesne limit grants land to a vassal', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A', government: 'feudal' });
    for (let i = 0; i < 8; i++) k.addSettlement(A.id, { x: 6 + i * 4, y: 10 });
    const ruler = k.world.characters.get(A.rulerId!)!;
    k.addChild(ruler); // a kinsman to rule the grant
    for (let d = 0; d < 360 * 2 + 1; d++) k.game.step();
    expect(A.vassalIds.length).toBeGreaterThanOrEqual(1);
    const v = k.world.realms.get(A.vassalIds[0])!;
    expect(v.liegeId).toBe(A.id);
    expect(v.settlementIds.length).toBeGreaterThanOrEqual(1);
    expect(A.settlementIds.length).toBeLessThan(8);
    expect(v.rulerId).not.toBeNull();
    expect(k.game.errorCount).toBe(0);
  });

  it('restless vassals eventually rise (independence war) or are released', () => {
    const k = mkGame();
    const L = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'L', government: 'feudal' });
    const V = k.politics.createRealm({ cultureId: 1, religionId: 2, name: 'V', liegeId: L.id });
    k.addSettlement(L.id, { x: 10, y: 10 });
    k.addSettlement(V.id, { x: 14, y: 10, religions: { 2: 1 } });
    L.centralization = 4;
    L.legitimacy = 10;
    L.stability = 20;
    k.state.strengths.set(L.id, 100);
    k.state.strengths.set(V.id, 80);
    let acted = false;
    for (let m = 0; m < 12 * 25 && !acted; m++) {
      L.legitimacy = Math.min(L.legitimacy, 20);
      for (let d = 0; d < 30; d++) k.game.step();
      acted = V.liegeId === null || k.military.declareWar.mock.calls.some((c) => (c[2] as any).kind === 'independence');
    }
    expect(acted).toBe(true);
    if (k.military.declareWar.mock.calls.length) {
      const c = k.military.declareWar.mock.calls[0] as any[];
      expect(c[0]).toBe(V.id);
      expect(c[1]).toBe(L.id);
    }
  });

  it('a giant with stability near zero for years collapses and frees its vassals', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A', government: 'feudal' });
    for (let i = 0; i < 7; i++) k.addSettlement(A.id, { x: 5 + i * 8, y: 10 });
    const V1 = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'V1', liegeId: A.id });
    const V2 = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'V2', liegeId: A.id });
    k.addSettlement(V1.id, { x: 5, y: 30 });
    k.addSettlement(V2.id, { x: 20, y: 30 });
    A.rank = 3;
    A.stability = 0;
    A.legitimacy = 0;
    A.ext.lowStab = 40;
    A.ext.exhaust = 30;
    for (let d = 0; d < 30; d++) k.game.step();
    expect(V1.liegeId).toBeNull();
    expect(V2.liegeId).toBeNull();
    expect(A.vassalIds).toEqual([]);
    const live = [...k.world.realms.values()].filter((r) => r.destroyedTick === null);
    expect(live.length).toBeGreaterThan(3);
    expect(A.settlementIds.length).toBeLessThan(7);
    expect(k.world.chronicle.some((c) => /collapses/.test(c.text))).toBe(true);
    expect(k.game.errorCount).toBe(0);
    void years;
  });
});

import { describe, expect, it, vi } from 'vitest';
import { years } from '../core/util';
import { mkGame } from './testkit';

function setupRealm(k: ReturnType<typeof mkGame>, law: any, settlements = 2) {
  const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A', government: 'feudal' });
  A.succession = law;
  for (let i = 0; i < settlements; i++) k.addSettlement(A.id);
  return A;
}

describe('succession', () => {
  it('primogeniture installs the heir and emits rulerChanged', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture');
    const ruler = k.world.characters.get(A.rulerId!)!;
    const heir = k.addChild(ruler, { birthTick: k.world.tick - years(25) });
    const spare = k.addChild(ruler, { birthTick: k.world.tick - years(20) });
    const changed = vi.fn();
    k.ctx.events.on('rulerChanged', changed);
    k.api.characters.kill(ruler.id);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledWith({
      realmId: A.id,
      oldRulerId: ruler.id,
      newRulerId: heir.id,
      reason: 'inheritance',
    });
    expect(A.rulerId).toBe(heir.id);
    expect(heir.rulerOf).toBe(A.id);
    expect(heir.role).toBe('ruler');
    expect(ruler.rulerOf).toBeNull();
    expect(spare.claims).toContain(A.id); // passed-over close kin keep a claim
    expect(A.legitimacy).toBeGreaterThan(60);
    expect(k.world.chronicle.some((c) => /passes to/.test(c.text))).toBe(true);
  });

  it('a minor inherits under a regency', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture');
    const ruler = k.world.characters.get(A.rulerId!)!;
    const kid = k.addChild(ruler, { birthTick: k.world.tick - years(8) });
    const before = A.legitimacy;
    k.api.characters.kill(ruler.id);
    expect(A.rulerId).toBe(kid.id);
    expect(A.legitimacy).toBeLessThan(before);
    expect(A.mods.some((m) => m.id === 'regency')).toBe(true);
    expect(A.ext.regencyUntil).toBeGreaterThan(k.world.tick);
  });

  it('partition splits a 6-settlement realm among the children', () => {
    const k = mkGame();
    const A = setupRealm(k, 'partition', 6);
    const ruler = k.world.characters.get(A.rulerId!)!;
    const c1 = k.addChild(ruler, { birthTick: k.world.tick - years(28) });
    const c2 = k.addChild(ruler, { birthTick: k.world.tick - years(25) });
    const c3 = k.addChild(ruler, { birthTick: k.world.tick - years(22) });
    const capital = A.capitalId;
    const created = vi.fn();
    const transferred = vi.fn();
    k.ctx.events.on('realmCreated', created);
    k.ctx.events.on('settlementTransferred', transferred);
    k.api.characters.kill(ruler.id);
    expect(A.rulerId).toBe(c1.id);
    expect(A.capitalId).toBe(capital);
    expect(created).toHaveBeenCalledTimes(2);
    expect(transferred).toHaveBeenCalled();
    for (const call of transferred.mock.calls) expect(call[0].reason).toBe('partition');
    const live = [...k.world.realms.values()].filter((r) => r.destroyedTick === null);
    expect(live.length).toBe(3);
    const rulers = live.map((r) => r.rulerId);
    expect(rulers).toEqual(expect.arrayContaining([c1.id, c2.id, c3.id]));
    let total = 0;
    for (const r of live) {
      expect(r.settlementIds.length).toBeGreaterThanOrEqual(1);
      total += r.settlementIds.length;
    }
    expect(total).toBe(6);
    expect(A.settlementIds.length).toBeGreaterThan(1);
    expect(k.world.chronicle.some((c) => /partitioned/.test(c.text))).toBe(true);
    // every settlement is consistent
    for (const s of k.world.settlements.values()) expect(k.world.realms.get(s.realmId)!.settlementIds).toContain(s.id);
  });

  it('union: an heir who already rules another realm merges the smaller into the larger', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture', 2);
    const B = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'B', government: 'feudal' });
    for (let i = 0; i < 5; i++) k.addSettlement(B.id);
    const ruler = k.world.characters.get(A.rulerId!)!;
    const heir = k.world.characters.get(B.rulerId!)!;
    ruler.childIds.push(heir.id);
    heir.fatherId = ruler.id;
    const destroyed = vi.fn();
    k.ctx.events.on('realmDestroyed', destroyed);
    k.api.characters.kill(ruler.id);
    expect(destroyed).toHaveBeenCalledTimes(1);
    expect(destroyed.mock.calls[0][0]).toMatchObject({ realmId: A.id, absorbedById: B.id });
    expect(A.destroyedTick).not.toBeNull();
    expect(B.rulerId).toBe(heir.id);
    expect(B.settlementIds.length).toBe(7);
    expect(k.world.chronicle.some((c) => /united/.test(c.text))).toBe(true);
  });

  it('union keeps the heir in the larger realm when the dead ruler held more', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture', 5);
    const B = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'B', government: 'feudal' });
    k.addSettlement(B.id);
    const ruler = k.world.characters.get(A.rulerId!)!;
    const heir = k.world.characters.get(B.rulerId!)!;
    ruler.childIds.push(heir.id);
    k.api.characters.kill(ruler.id);
    expect(B.destroyedTick).not.toBeNull();
    expect(A.rulerId).toBe(heir.id);
    expect(heir.rulerOf).toBe(A.id);
    expect(A.settlementIds.length).toBe(6);
  });

  it('no heir at all always yields a ruler (small realm: court usurper or rebuilt dynasty)', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture', 2);
    const ruler = k.world.characters.get(A.rulerId!)!;
    k.api.characters.kill(ruler.id);
    expect(A.destroyedTick).toBeNull();
    expect(A.rulerId).not.toBeNull();
    expect(A.rulerId).not.toBe(ruler.id);
    const nr = k.world.characters.get(A.rulerId!)!;
    expect(nr.deathTick).toBeNull();
    expect(nr.rulerOf).toBe(A.id);
  });

  it('a courtier usurps and founds a new dynasty', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture', 2);
    const ruler = k.world.characters.get(A.rulerId!)!;
    const cour = k.addChar({ realmId: A.id });
    A.council = { marshal: cour.id };
    k.api.characters.kill(ruler.id);
    expect(A.rulerId).toBe(cour.id);
    expect(cour.dynastyId).not.toBeNull();
    expect(A.legitimacy).toBeLessThan(60);
  });

  it('a big realm without heir or court shatters into ruled successors', () => {
    const k = mkGame();
    const A = setupRealm(k, 'primogeniture', 8);
    const ruler = k.world.characters.get(A.rulerId!)!;
    k.api.characters.kill(ruler.id);
    expect(A.destroyedTick).not.toBeNull();
    const live = [...k.world.realms.values()].filter((r) => r.destroyedTick === null);
    expect(live.length).toBeGreaterThanOrEqual(1);
    for (const r of live) {
      expect(r.rulerId).not.toBeNull();
      expect(k.world.characters.get(r.rulerId!)!.deathTick).toBeNull();
    }
    for (const s of k.world.settlements.values()) expect(k.world.realms.get(s.realmId)!.destroyedTick).toBeNull();
  });

  it('a vassal without heir may revert to its liege; never leaves a realm rulerless', () => {
    for (let seed = 0; seed < 8; seed++) {
      const k = mkGame();
      k.world.rngState = [seed + 1, 2, 3, 4];
      const L = setupRealm(k, 'primogeniture', 3);
      const V = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'V', liegeId: L.id });
      k.addSettlement(V.id);
      const ruler = k.world.characters.get(V.rulerId!)!;
      k.api.characters.kill(ruler.id);
      for (const r of k.world.realms.values()) {
        if (r.destroyedTick === null) expect(r.rulerId).not.toBeNull();
      }
    }
  });

  it('elective succession picks among the pool by skill and opinion', () => {
    const k = mkGame();
    const A = setupRealm(k, 'elective', 2);
    const ruler = k.world.characters.get(A.rulerId!)!;
    const weak = k.addChild(ruler, { skills: { diplomacy: 1, martial: 1, stewardship: 1, intrigue: 1, learning: 1, prowess: 1 } });
    const strong = k.addChild(ruler, { skills: { diplomacy: 20, martial: 20, stewardship: 20, intrigue: 1, learning: 1, prowess: 1 } });
    k.api.characters.kill(ruler.id);
    expect(A.rulerId).toBe(strong.id);
    expect(weak.claims).toContain(A.id); // passed-over kin keep a claim
    expect(k.world.chronicle.some((c) => /chosen/.test(c.text))).toBe(true);
  });

  it('succession in a republic does not require kin', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'R', government: 'republic' });
    k.addSettlement(A.id);
    const ruler = k.world.characters.get(A.rulerId!)!;
    const cand = k.addChar({ realmId: A.id });
    k.state.heirsFn = () => [cand.id];
    k.api.characters.kill(ruler.id);
    expect(A.rulerId).toBe(cand.id);
  });
});

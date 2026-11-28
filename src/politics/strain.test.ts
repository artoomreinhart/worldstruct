import { describe, expect, it } from 'vitest';
import { disaffection, overextension, realmCapacity } from './strain';
import { mkGame } from './testkit';
import { makeCache, type PCtx } from './base';
import { realmFullName } from './info';

function pctx(k: ReturnType<typeof mkGame>): PCtx {
  return { ctx: k.ctx, world: k.world, rng: k.ctx.rng, cache: makeCache() };
}

describe('realm strain', () => {
  it('a realm within its capacity is not over-extended; a bloated one is', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A', government: 'feudal' });
    for (let i = 0; i < 3; i++) k.addSettlement(A.id);
    const p = pctx(k);
    expect(overextension(p, A)).toBe(0);
    const cap = realmCapacity(p, A);
    for (let i = 0; i < 20; i++) k.addSettlement(A.id);
    expect(A.settlementIds.length).toBeGreaterThan(cap + 5);
    expect(overextension(p, A)).toBeGreaterThan(10);
  });

  it('restless settlements far from a shaky crown are more disaffected than the capital', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A', government: 'feudal' });
    const cap = k.addSettlement(A.id, { x: 10, y: 10 });
    const far = k.addSettlement(A.id, { x: 50, y: 10 });
    A.capitalId = cap.id;
    const p = pctx(k);
    A.stability = 70;
    const calm = disaffection(p, far, A, 0);
    A.stability = 25;
    A.legitimacy = 40;
    const shaky = disaffection(p, far, A, 0);
    expect(shaky).toBeGreaterThan(calm + 15);
    expect(disaffection(p, cap, A, 0)).toBeLessThan(shaky);
  });

  it('small realms are named by their government, not always as tribes', () => {
    const k = mkGame();
    const A = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'Avaria', government: 'feudal' });
    k.addSettlement(A.id);
    A.rank = 0;
    expect(realmFullName(A)).toMatch(/^(Lordship|County) of Avaria$/);
    A.government = 'tribal';
    expect(realmFullName(A)).toBe('Avaria Tribe');
    A.government = 'republic';
    expect(realmFullName(A)).toBe('Commune of Avaria');
  });
});

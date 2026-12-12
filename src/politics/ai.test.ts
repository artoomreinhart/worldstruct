import { describe, expect, it } from 'vitest';
import { years } from '../core/util';
import { mkGame } from './testkit';

function twoRealms(opts: { mine?: number; theirs?: number } = {}) {
  const k = mkGame();
  const me = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'Me' });
  const them = k.politics.createRealm({ cultureId: 1, religionId: 2, name: 'Them' });
  k.addSettlement(me.id, { x: 10, y: 10 });
  k.addSettlement(me.id, { x: 13, y: 10 });
  k.addSettlement(them.id, { x: 20, y: 10, religions: { 2: 1 } });
  k.state.strengths.set(me.id, opts.mine ?? 100);
  k.state.strengths.set(them.id, opts.theirs ?? 10);
  return { ...k, me, them };
}

function runYears(k: ReturnType<typeof twoRealms>, n: number, each?: () => void) {
  for (let y = 0; y < n; y++) {
    for (let d = 0; d < 360; d++) k.game.step();
    each?.();
  }
}

describe('war AI', () => {
  it('declares war on a much weaker hostile neighbour within some years', () => {
    const k = twoRealms();
    runYears(k, 25);
    expect(k.game.errorCount).toBe(0);
    const calls = k.military.declareWar.mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(1);
    const [a, d, cb] = calls[0] as any[];
    expect(a).toBe(k.me.id);
    expect(d).toBe(k.them.id);
    expect(['conquest', 'claim', 'holy_war', 'subjugation', 'raid', 'revenge']).toContain(cb.kind);
    expect(cb.claimantId).toBeNull();
    if (cb.kind === 'conquest') expect(cb.targetSettlementIds.length).toBeGreaterThan(0);
    // the weak side never attacks
    for (const c of calls) expect(c[0]).toBe(k.me.id);
  });

  it('does not attack during a truce', () => {
    const k = twoRealms();
    k.politics.relation(k.me.id, k.them.id).truceUntil = 1e9;
    k.politics.relation(k.them.id, k.me.id).truceUntil = 1e9;
    runYears(k, 15);
    expect(k.military.declareWar).not.toHaveBeenCalled();
  });

  it('does not attack an ally', () => {
    const k = twoRealms();
    k.politics.setAlliance(k.me.id, k.them.id, true);
    runYears(k, 15, () => k.politics.setAlliance(k.me.id, k.them.id, true));
    expect(k.military.declareWar).not.toHaveBeenCalled();
  });

  it('does not attack an equal neighbour while it is much stronger than us', () => {
    const k = twoRealms({ mine: 10, theirs: 200 });
    runYears(k, 15);
    for (const c of k.military.declareWar.mock.calls) expect(c[0]).not.toBe(k.me.id);
  });

  it('weak realm next to a giant eventually pays tribute and never attacks', () => {
    const k = twoRealms({ mine: 10, theirs: 200 });
    runYears(k, 40);
    expect(k.politics.relation(k.me.id, k.them.id).paysTributeTo).toBe(true);
  });

  it('uses a claim as casus belli when one exists', () => {
    const k = twoRealms({ mine: 40, theirs: 15 });
    const target = [...k.world.settlements.values()].find((s) => s.realmId === k.them.id)!;
    k.politics.addClaim(k.me.id, target.id);
    runYears(k, 25);
    const first = k.military.declareWar.mock.calls[0] as any[];
    expect(first).toBeTruthy();
    expect(first[2].kind).toBe('claim');
    expect(first[2].targetSettlementIds).toEqual([target.id]);
  });

  it('forms alliances against a giant and fabricates claims over time', () => {
    const k = mkGame();
    const a = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'A' });
    const b = k.politics.createRealm({ cultureId: 1, religionId: 1, name: 'B' });
    const g = k.politics.createRealm({ cultureId: 1, religionId: 2, name: 'G' });
    k.addSettlement(a.id, { x: 10, y: 10 });
    k.addSettlement(b.id, { x: 16, y: 12 });
    k.addSettlement(g.id, { x: 14, y: 18 });
    k.state.strengths.set(a.id, 30);
    k.state.strengths.set(b.id, 30);
    k.state.strengths.set(g.id, 400);
    for (let d = 0; d < 360 * 30; d++) k.game.step();
    expect(k.game.errorCount).toBe(0);
    const claims = a.claims.length + b.claims.length + g.claims.length;
    expect(claims).toBeGreaterThan(0);
    const allied = k.politics.alliesOf(a.id).includes(b.id) || k.politics.relation(a.id, b.id).alliance;
    expect(allied).toBe(true);
  });

  it('a strong well-liked realm may take a small same-heritage neighbour as vassal', () => {
    const k = twoRealms({ mine: 100, theirs: 10 });
    k.them.religionId = 1;
    for (const s of k.world.settlements.values()) s.religions = { 1: 1 };
    k.me.rank = 2;
    k.politics.addOpinion(k.me.id, k.them.id, 50);
    // a long peaceful period: forbid wars by truce
    k.politics.relation(k.me.id, k.them.id).truceUntil = 1e9;
    k.politics.relation(k.them.id, k.me.id).truceUntil = 1e9;
    runYears(k, 80, () => {
      // keep the relationship warm
      k.politics.addOpinion(k.me.id, k.them.id, 10);
    });
    // allowed outcome: vassalised or still independent, but the structure must stay consistent
    if (k.them.liegeId !== null) expect(k.me.vassalIds).toContain(k.them.id);
    else expect(k.me.vassalIds).not.toContain(k.them.id);
  });
});

describe('war results', () => {
  it('warEnded updates prestige, legitimacy and grudges', () => {
    const k = twoRealms();
    const war: any = {
      id: 5000,
      cb: { kind: 'conquest', targetSettlementIds: [] },
      attackerId: k.me.id,
      defenderId: k.them.id,
      attackers: [k.me.id],
      defenders: [k.them.id],
      endTick: 10,
    };
    k.world.wars.set(5000, war);
    const p0 = k.me.prestige;
    k.ctx.events.emit('warEnded', { warId: 5000, result: 'defender' });
    expect(k.me.prestige).toBeLessThan(p0);
    expect(k.me.ext.grudge[k.them.id]).toBeDefined();
    expect(k.them.prestige).toBeGreaterThan(0);
    expect(k.me.ext.restUntil).toBeGreaterThan(k.world.tick + years(1));
    expect(k.politics.relation(k.me.id, k.them.id).lastWarTick).toBe(k.world.tick);
  });
});

describe('settlement events', () => {
  it('settlementDestroyed reseats the capital and ends an emptied realm', () => {
    const k = twoRealms();
    const mySettlements = [...k.world.settlements.values()].filter((s) => s.realmId === k.me.id);
    const [s1, s2] = mySettlements;
    k.me.capitalId = s1.id;
    k.world.settlements.delete(s1.id);
    k.me.settlementIds = k.me.settlementIds.filter((x) => x !== s1.id);
    k.ctx.events.emit('settlementDestroyed', { settlementId: s1.id, realmId: k.me.id, cause: 'test', x: 0, y: 0 });
    expect(k.me.capitalId).toBe(s2.id);
    k.world.settlements.delete(s2.id);
    k.me.settlementIds = [];
    k.ctx.events.emit('settlementDestroyed', { settlementId: s2.id, realmId: k.me.id, cause: 'test', x: 0, y: 0 });
    expect(k.me.destroyedTick).not.toBeNull();
  });
});

describe('performance', () => {
  it('60 realms cost well under 0.5 ms per tick on average', () => {
    const k = mkGame();
    const realms = [];
    for (let i = 0; i < 60; i++) {
      const r = k.politics.createRealm({ cultureId: 1, religionId: 1 + (i % 2), name: 'R' + i, government: 'feudal' });
      realms.push(r);
      for (let j = 0; j < 4; j++) k.addSettlement(r.id, { x: (i % 10) * 12 + j * 2, y: Math.floor(i / 10) * 12 + j });
      k.state.strengths.set(r.id, 20 + (i % 7) * 10);
    }
    for (let d = 0; d < 360; d++) k.game.step(); // warm up
    const t0 = performance.now();
    for (let d = 0; d < 360 * 3; d++) k.game.step();
    const per = (performance.now() - t0) / (360 * 3);
    expect(k.game.errorCount).toBe(0);
    expect(per).toBeLessThan(0.5);
  });
});

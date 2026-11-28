import { describe, expect, it } from 'vitest';
import { Structure } from '../core/constants';
import { dominant } from '../core/util';
import type { Game } from '../core/game';
import type { Culture } from '../core/types';
import { makeGame, mkRealm, mkSettlement, runYears } from './testutil';

const sum = (sh: Record<number, number>) => Object.values(sh).reduce((a, b) => a + b, 0);

function checkShares(g: Game) {
  for (const s of g.world.settlements.values()) {
    expect(sum(s.cultures)).toBeGreaterThan(0.99);
    expect(sum(s.cultures)).toBeLessThan(1.01);
    for (const v of Object.values(s.cultures)) expect(v).toBeGreaterThan(0);
  }
}

describe('assimilation', () => {
  it('moves a mixed settlement toward the realm culture and fires one flip event', () => {
    const g = makeGame(21);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const b = api.createCulture({ originX: 30, originY: 30 });
    const realm = mkRealm(g, a.id);
    const s = mkSettlement(g, realm, 20, 20, 600, { [b.id]: 0.85, [a.id]: 0.15 });
    const flips: { from: number; to: number }[] = [];
    g.ctx.events.on('settlementCultureChanged', (e) => flips.push({ from: e.fromId, to: e.toId }));
    let start = 0;
    let flipYear = -1;
    for (let y = 1; y <= 220; y++) {
      runYears(g, 1);
      if (flipYear < 0 && flips.length) flipYear = y;
      if (y === 30) start = s.cultures[a.id] ?? 0;
      checkShares(g);
    }
    expect(start).toBeGreaterThan(0.15);
    expect(flips[0]).toEqual({ from: b.id, to: a.id });
    expect(flips.filter((f) => f.from === b.id).length).toBe(1);
    expect(dominant(s.cultures)).toBe(a.id);
    console.log(`unrelated flip after ${flipYear} years`);
    expect(flipYear).toBeGreaterThan(40);
    expect(flipYear).toBeLessThan(180);
    expect(g.world.chronicle.some((c) => c.category === 'culture' && c.text.includes(s.name))).toBe(true);
    expect(g.errorCount).toBe(0);
  });

  it('is faster within a heritage group and slower in big cities', () => {
    const run = (related: boolean, pop: number): number => {
      const g = makeGame(12);
      const api = g.ctx.api.culture;
      const a = api.createCulture({ originX: 10, originY: 10 });
      const b = related ? api.createCulture({ originX: 12, originY: 10, parentId: a.id }) : api.createCulture({ originX: 30, originY: 30 });
      const realm = mkRealm(g, a.id);
      const s = mkSettlement(g, realm, 20, 20, pop, { [b.id]: 0.9, [a.id]: 0.1 });
      let year = 0;
      let flipped = -1;
      g.ctx.events.on('settlementCultureChanged', () => { if (flipped < 0) flipped = year; });
      for (year = 1; year <= 300 && flipped < 0; year++) runYears(g, 1);
      void s;
      return flipped < 0 ? 999 : flipped;
    };
    const kin = run(true, 500);
    const strangers = run(false, 500);
    const bigCity = run(false, 6000);
    console.log(`flip years: kin=${kin} strangers=${strangers} bigCity=${bigCity}`);
    expect(kin).toBeLessThan(strangers);
    expect(bigCity).toBeGreaterThan(strangers);
    expect(kin).toBeGreaterThan(15);
  });

  it('without a realm promoting it, minorities drift to the local majority', () => {
    const g = makeGame(13);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const b = api.createCulture({ originX: 30, originY: 30 });
    const c = api.createCulture({ originX: 20, originY: 40 });
    const realm = mkRealm(g, c.id); // ruled by a third people
    const s = mkSettlement(g, realm, 20, 20, 400, { [a.id]: 0.7, [b.id]: 0.3 });
    runYears(g, 120);
    expect(s.cultures[b.id] ?? 0).toBeLessThan(0.3);
    checkShares(g);
  });

  it('survives dangling ids', () => {
    const g = makeGame(14);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const realm = mkRealm(g, 424242);
    mkSettlement(g, realm, 20, 20, 400, { [a.id]: 0.5, 777777: 0.5 }, { tradeLinks: [999999] });
    mkSettlement(g, { ...realm, id: 31337 }, 22, 22, 400, { [a.id]: 1 });
    runYears(g, 5);
    expect(g.errorCount).toBe(0);
  });
});

describe('bookkeeping', () => {
  it('refreshes population and marks extinction after 5 years of zero', () => {
    const g = makeGame(15);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const b = api.createCulture({ originX: 30, originY: 30 });
    const realm = mkRealm(g, a.id);
    mkSettlement(g, realm, 20, 20, 1000, { [a.id]: 0.6, [b.id]: 0.4 });
    runYears(g, 1);
    expect(Math.abs(a.population - 600)).toBeLessThan(15);
    expect(Math.abs(b.population - 400)).toBeLessThan(15);
    expect(a.extinctTick).toBeNull();
    // wipe the b people out
    for (const s of g.world.settlements.values()) s.cultures = { [a.id]: 1 };
    runYears(g, 3);
    expect(b.population).toBe(0);
    expect(b.extinctTick).toBeNull();
    runYears(g, 3);
    expect(b.extinctTick).not.toBeNull();
    expect(a.extinctTick).toBeNull();
    expect(g.world.chronicle.some((c) => c.text.includes(b.name) && c.text.includes('vanish'))).toBe(true);
    expect(g.errorCount).toBe(0);
  });
});

interface EraLog {
  years: number[]; // year at which era index i was reached
}

/** Run a culture with a given population curve and return when it reached each era. */
function eraRun(popAt: (y: number) => number, towns: (y: number) => number, yearsToRun: number, seed = 21, contactEra?: () => number): { log: EraLog; c: Culture; g: Game } {
  const g = makeGame(seed, 64);
  const api = g.ctx.api.culture;
  const c = api.createCulture({ originX: 10, originY: 10 });
  c.traditions = [];
  const realm = mkRealm(g, c.id);
  const sets = Array.from({ length: 6 }, (_, i) => mkSettlement(g, realm, 8 + i * 6, 20 + (i % 2) * 5, 100, { [c.id]: 1 }));
  const log: EraLog = { years: [0] };
  let other: Culture | undefined;
  if (contactEra) {
    other = api.createCulture({ originX: 50, originY: 50 });
    const r2 = mkRealm(g, other.id);
    mkSettlement(g, r2, 50, 50, 1000, { [other.id]: 1 });
    sets[0].tradeLinks.push(Array.from(g.world.settlements.keys()).pop()!);
  }
  g.ctx.addSystem({
    id: 'testpop',
    yearly() {
      const y = Math.floor(g.world.tick / 360);
      const tot = popAt(y);
      const n = Math.max(1, Math.min(6, Math.round(towns(y))));
      sets.forEach((s, i) => {
        s.pop = i < n ? tot / n : 0;
        s.tier = s.pop >= 3000 ? 3 : s.pop >= 800 ? 2 : s.pop >= 150 ? 1 : 0;
        s.buildings[Structure.Library] = s.pop >= 3000 ? 1 : 0;
      });
      if (other && contactEra) other.era = contactEra();
    },
  });
  for (let y = 1; y <= yearsToRun; y++) {
    runYears(g, 1);
    while (log.years.length <= c.era) log.years.push(y);
  }
  return { log, c, g };
}

describe('research & eras', () => {
  it('a leading culture advances through the eras on schedule', () => {
    // plausible leader: 100 -> ~3k by 100y, 15k by 200, 40k by 350, 80k by 600
    const popAt = (y: number) => Math.min(120000, 100 * Math.exp(y / 28) + y * 40);
    const towns = (y: number) => 1 + y / 50;
    const { log, c, g } = eraRun(popAt, towns, 950);
    console.log(`leader era years: ${log.years.join(', ')}; known=${c.innovations.length}`);
    expect(c.era).toBeGreaterThanOrEqual(4);
    expect(log.years[1]).toBeGreaterThan(30);
    expect(log.years[1]).toBeLessThan(160);
    expect(g.errorCount).toBe(0);
    const first = g.world.chronicle.filter((e) => e.importance === 3 && e.text.includes('first people'));
    expect(first.length).toBeGreaterThanOrEqual(2);
  });

  it('a small isolated culture lags far behind', () => {
    const { log, c } = eraRun(() => 400, () => 1, 600);
    console.log(`backward era years: ${log.years.join(', ')}; known=${c.innovations.length}`);
    const leader = eraRun((y) => Math.min(120000, 100 * Math.exp(y / 28) + y * 40), (y) => 1 + y / 50, 600).log;
    expect(c.era).toBeLessThan(leader.years.length - 1);
  });

  it('contact with a more advanced neighbour speeds research up', () => {
    const alone = eraRun(() => 3000, () => 2, 400, 31);
    const near = eraRun(() => 3000, () => 2, 400, 31, () => 4);
    console.log(`alone era=${alone.c.era}/${alone.c.innovations.length} contact era=${near.c.era}/${near.c.innovations.length}`);
    expect(near.c.innovations.length).toBeGreaterThan(alone.c.innovations.length + 2);
  });
});

describe('majority hysteresis', () => {
  it('a razor-thin lead trading hands does not flip the recorded majority', () => {
    const g = makeGame(71);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const b = api.createCulture({ originX: 30, originY: 30 });
    const realm = mkRealm(g, 424242);
    const s = mkSettlement(g, realm, 20, 20, 800, { [a.id]: 0.52, [b.id]: 0.48 });
    let flips = 0;
    g.ctx.events.on('settlementCultureChanged', () => flips++);
    let swing = false;
    let active = true;
    g.ctx.addSystem({
      id: 'swing',
      monthly() {
        if (!active) return;
        swing = !swing;
        s.cultures = swing ? { [a.id]: 0.47, [b.id]: 0.53 } : { [a.id]: 0.53, [b.id]: 0.47 };
      },
    });
    runYears(g, 20);
    expect(flips).toBe(0);
    // a clear change is recorded exactly once
    active = false;
    s.cultures = { [a.id]: 0.2, [b.id]: 0.8 };
    runYears(g, 6);
    expect(flips).toBe(1);
    expect(dominant(s.cultures)).toBe(b.id);
  });

  it('far-flung settlements chained together by a dense road of villages still diverge', () => {
    const g = makeGame(72, 96);
    const a = g.ctx.api.culture.createCulture({ originX: 10, originY: 10 });
    const r1 = mkRealm(g, a.id);
    const r2 = mkRealm(g, a.id);
    // a continuous chain of towns every 6 tiles: single-linkage clustering would see one blob
    for (let i = 0; i < 14; i++) mkSettlement(g, i < 7 ? r1 : r2, 6 + i * 6, 40, 900, { [a.id]: 1 });
    runYears(g, 150);
    expect(Array.from(g.world.cultures.values()).filter((c) => c.parentId === a.id).length).toBeGreaterThanOrEqual(1);
    checkShares(g);
  });

  it('a tiny old daughter culture is absorbed back into its parent', () => {
    const g = makeGame(73);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const kid = api.createCulture({ originX: 20, originY: 20, parentId: a.id });
    const realm = mkRealm(g, a.id);
    mkSettlement(g, realm, 20, 20, 3000, { [a.id]: 0.97, [kid.id]: 0.03 });
    mkSettlement(g, realm, 30, 20, 800, { [a.id]: 1 });
    runYears(g, 60);
    expect(g.world.cultures.get(kid.id)!.extinctTick).not.toBeNull();
    expect(g.world.chronicle.some((e) => e.text.includes('absorbed back'))).toBe(true);
    checkShares(g);
  });
});

describe('divergence & hybrids', () => {
  it('a culture split across distant regions eventually spawns a child culture', () => {
    const g = makeGame(41, 64);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const r1 = mkRealm(g, a.id);
    const r2 = mkRealm(g, a.id);
    for (let i = 0; i < 5; i++) mkSettlement(g, r1, 8 + i * 3, 10 + (i % 2) * 3, 900, { [a.id]: 1 });
    for (let i = 0; i < 3; i++) mkSettlement(g, r2, 52 - i * 3, 50 - (i % 2) * 3, 700, { [a.id]: 1 });
    const created: number[] = [];
    g.ctx.events.on('cultureCreated', (e) => created.push(e.cultureId));
    runYears(g, 110);
    const kids = Array.from(g.world.cultures.values()).filter((c) => c.parentId === a.id);
    expect(kids.length).toBeGreaterThanOrEqual(1);
    const kid = kids[0];
    expect(kid.heritageId).toBe(a.id);
    expect(created).toContain(kid.id);
    // the far settlements now follow the child culture, the core stays
    const far = Array.from(g.world.settlements.values()).filter((s) => s.x > 40);
    expect(far.every((s) => dominant(s.cultures) === kid.id)).toBe(true);
    const near = Array.from(g.world.settlements.values()).filter((s) => s.x < 20);
    expect(near.every((s) => dominant(s.cultures) === a.id)).toBe(true);
    expect(g.world.chronicle.some((e) => e.importance === 2 && e.text.includes(kid.name))).toBe(true);
    checkShares(g);
    expect(g.errorCount).toBe(0);
  });

  it('a compact culture does not diverge', () => {
    const g = makeGame(42, 64);
    const a = g.ctx.api.culture.createCulture({ originX: 10, originY: 10 });
    const r1 = mkRealm(g, a.id);
    for (let i = 0; i < 8; i++) mkSettlement(g, r1, 8 + i * 3, 10 + (i % 2) * 3, 900, { [a.id]: 1 });
    runYears(g, 150);
    expect(Array.from(g.world.cultures.values()).filter((c) => c.parentId === a.id).length).toBe(0);
  });

  it('a long-lived 50/50 frontier town can give rise to a hybrid culture', () => {
    let born = 0;
    for (let seed = 50; seed < 58 && !born; seed++) {
      const g = makeGame(seed);
      const api = g.ctx.api.culture;
      const a = api.createCulture({ originX: 10, originY: 10 });
      const b = api.createCulture({ originX: 30, originY: 30 });
      const realm = mkRealm(g, 424242); // nobody's culture promoted: no pull toward either
      const s = mkSettlement(g, realm, 20, 20, 400, { [a.id]: 0.5, [b.id]: 0.5 });
      // hold the balance so only the clock matters
      g.ctx.addSystem({ id: 'hold', monthly() { if (Array.from(g.world.cultures.values()).some((c) => c.ext.hybridWith !== undefined)) return; s.cultures = { [a.id]: 0.5, [b.id]: 0.5 }; } });
      runYears(g, 150);
      const hyb = Array.from(g.world.cultures.values()).find((c) => c.ext.hybridWith !== undefined);
      if (hyb) {
        born++;
        expect(hyb.heritageId).toBe(g.world.cultures.get(hyb.parentId!)!.heritageId);
        expect(s.cultures[hyb.id] ?? 0).toBeGreaterThan(0.2);
        expect(api.acceptance(hyb.id, a.id)).toBeGreaterThan(0.8);
        checkShares(g);
      }
    }
    expect(born).toBeGreaterThan(0);
  });
});

describe('value drift & traditions', () => {
  it('war pushes militarism up and new traditions appear (max 5)', () => {
    const g = makeGame(61);
    const a = g.ctx.api.culture.createCulture({ originX: 10, originY: 10 });
    a.values.militarism = 0;
    (a.ext.baseVals as any).militarism = 0;
    const realm = mkRealm(g, a.id, { warIds: [1, 2, 3] });
    mkSettlement(g, realm, 20, 20, 900, { [a.id]: 1 });
    const t0 = a.traditions.slice();
    runYears(g, 400);
    expect(a.values.militarism).toBeGreaterThan(0.2);
    for (const k of Object.values(a.values)) expect(Math.abs(k)).toBeLessThanOrEqual(1);
    expect(a.traditions.length).toBeLessThanOrEqual(5);
    expect(a.traditions.join()).not.toBe(t0.join());
    expect(new Set(a.traditions).size).toBe(a.traditions.length);
  });
});

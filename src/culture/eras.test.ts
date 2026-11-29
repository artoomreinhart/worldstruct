import { describe, expect, it } from 'vitest';
import { ERA_NAMES, MAX_ERA, Structure } from '../core/constants';
import type { Game } from '../core/game';
import type { Culture } from '../core/types';
import { ERA_COMPLETE, INNOVATIONS, INNOVATION_BY_ID, INNOV_BY_ERA, RESEARCH_COST } from './catalog';
import { researchBase, RESEARCH_KNEE } from './sim';
import { makeGame, mkRealm, mkSettlement, runYears } from './testutil';

type Advance = { cultureId: number; era: number };

function listen(g: Game): Advance[] {
  const out: Advance[] = [];
  g.ctx.events.on('cultureEraAdvanced', (e) => out.push({ cultureId: e.cultureId, era: e.era }));
  return out;
}

describe('era catalogue', () => {
  it('gives every machine age 6 to 8 innovations and a research cost', () => {
    expect(INNOV_BY_ERA.length).toBe(ERA_NAMES.length);
    expect(RESEARCH_COST.length).toBe(ERA_NAMES.length);
    for (let era = 6; era <= MAX_ERA; era++) {
      expect(INNOV_BY_ERA[era].length).toBeGreaterThanOrEqual(6);
      expect(INNOV_BY_ERA[era].length).toBeLessThanOrEqual(8);
    }
    expect(new Set(INNOVATIONS.map((i) => i.id)).size).toBe(INNOVATIONS.length);
    for (const i of INNOVATIONS) {
      expect(i.name.length).toBeGreaterThan(2);
      expect(i.icon ?? '').not.toBe('');
      expect(i.desc.length).toBeGreaterThan(10);
      expect(Object.keys(i.fx).length).toBeGreaterThan(0);
    }
  });

  it('never locks an era behind itself: each can be completed from what came before', () => {
    for (const i of INNOVATIONS) {
      for (const r of i.req ?? []) {
        expect(INNOVATION_BY_ID.get(r), `${i.id} requires ${r}`).toBeDefined();
        expect(INNOVATION_BY_ID.get(r)!.era).toBeLessThanOrEqual(i.era);
      }
    }
    // knowing only the least each era demands of the one before must still allow completing the next
    const known = new Set<string>();
    for (let era = 0; era <= MAX_ERA; era++) {
      const need = Math.ceil(INNOV_BY_ERA[era].length * ERA_COMPLETE);
      for (let pass = 0; pass < 8; pass++) {
        for (const i of INNOVATIONS) {
          if (i.era <= era && !known.has(i.id) && (i.req ?? []).every((r) => known.has(r))) known.add(i.id);
        }
      }
      expect(INNOV_BY_ERA[era].filter((i) => known.has(i.id)).length).toBeGreaterThanOrEqual(need);
    }
  });

  it('damps the research of huge urban peoples without touching small ones', () => {
    const small = researchBase(2000, 3, 0, 1);
    expect(small).toBeCloseTo(0.5 + 0.5 * Math.log(1 + 2000 / 150) + 0.75 + 0.3, 6);
    expect(small).toBeLessThan(RESEARCH_KNEE);
    const huge = researchBase(2_000_000, 200, 150, 400);
    expect(huge).toBeGreaterThan(researchBase(200_000, 40, 20, 40));
    expect(huge).toBeLessThan(RESEARCH_KNEE * 4);
  });
});

describe('advanceToEra', () => {
  it('grants every earlier innovation, chronicles once and announces once', () => {
    const g = makeGame(81);
    const api = g.ctx.api.culture;
    const c = api.createCulture({ originX: 10, originY: 10 });
    const events = listen(g);
    const before = api.modifier(c.id, 'techSpeed');
    c.ext.rp = 500;
    c.ext.target = 'pottery';
    g.world.tick = 360;
    const entries = g.world.chronicle.length;
    api.advanceToEra(c.id, 7);
    expect(c.era).toBe(7);
    expect(INNOVATIONS.filter((i) => i.era < 7).every((i) => c.innovations.includes(i.id))).toBe(true);
    expect(INNOVATIONS.filter((i) => i.era > 7).some((i) => c.innovations.includes(i.id))).toBe(false);
    expect(new Set(c.innovations).size).toBe(c.innovations.length);
    expect(c.ext.rp).toBe(0);
    expect(c.ext.target).toBeUndefined();
    expect(api.modifier(c.id, 'techSpeed')).toBeGreaterThan(before); // cached modifiers refreshed
    expect(events).toEqual([{ cultureId: c.id, era: 7 }]);
    expect(g.world.chronicle.length).toBe(entries + 1);
    expect(g.world.chronicle.at(-1)!.text).toContain(ERA_NAMES[7]);
    expect(g.world.chronicle.at(-1)!.importance).toBe(3);
  });

  it('never goes backwards, clamps to the last era and ignores the dead and the unknown', () => {
    const g = makeGame(82);
    const api = g.ctx.api.culture;
    const c = api.createCulture({ originX: 10, originY: 10 });
    api.advanceToEra(c.id, 4);
    const events = listen(g);
    const known = c.innovations.slice();
    const entries = g.world.chronicle.length;
    api.advanceToEra(c.id, 2);
    api.advanceToEra(c.id, 4);
    api.advanceToEra(c.id, Number.NaN);
    api.advanceToEra(987654, 6);
    expect(c.era).toBe(4);
    expect(c.innovations).toEqual(known);
    expect(events).toEqual([]);
    expect(g.world.chronicle.length).toBe(entries);
    api.advanceToEra(c.id, 99);
    expect(c.era).toBe(MAX_ERA);
    expect(events).toEqual([{ cultureId: c.id, era: MAX_ERA }]);

    const gone = api.createCulture({ originX: 30, originY: 30 });
    gone.extinctTick = 10;
    api.advanceToEra(gone.id, 6);
    expect(gone.era).toBe(0);
  });

  it('is inherited by daughter and hybrid cultures', () => {
    const g = makeGame(83);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const b = api.createCulture({ originX: 30, originY: 30 });
    api.advanceToEra(a.id, 9);
    const child = api.createCulture({ originX: 12, originY: 12, parentId: a.id });
    const hybrid = api.createCulture({ originX: 20, originY: 20, parentId: b.id, hybridWithId: a.id });
    for (const kid of [child, hybrid]) {
      expect(kid.era).toBe(9);
      expect(INNOVATIONS.filter((i) => i.era < 9).every((i) => kid.innovations.includes(i.id))).toBe(true);
    }
  });
});

/** A large urban people with libraries: a leading civilisation. */
function bigPeople(seed: number, startEra: number): { g: Game; c: Culture } {
  const g = makeGame(seed, 64);
  const c = g.ctx.api.culture.createCulture({ originX: 10, originY: 10 });
  c.traditions = [];
  const realm = mkRealm(g, c.id);
  for (let i = 0; i < 6; i++) {
    const s = mkSettlement(g, realm, 8 + i * 6, 20 + (i % 2) * 5, 20000, { [c.id]: 1 });
    s.buildings[Structure.Library] = 3;
  }
  g.ctx.api.culture.advanceToEra(c.id, startEra);
  return { g, c };
}

describe('natural progression through the machine ages', () => {
  it('climbs from the Renaissance to the Stellar Age one era at a time, announcing each', () => {
    const { g, c } = bigPeople(84, 5);
    const events = listen(g);
    const reached: number[] = [];
    for (let y = 1; y <= 1200 && c.era < MAX_ERA; y++) {
      const was = c.era;
      runYears(g, 1);
      if (c.era !== was) reached.push(y);
    }
    expect(c.era).toBe(MAX_ERA);
    expect(events.filter((e) => e.cultureId === c.id).map((e) => e.era)).toEqual([6, 7, 8, 9, 10]);
    for (let era = 6; era <= MAX_ERA; era++) {
      expect(g.world.chronicle.some((e) => e.importance === 3 && e.text.includes(`first people in the world to enter the ${ERA_NAMES[era]}`))).toBe(true);
    }
    // no age flashes by, none takes forever
    for (let i = 1; i < reached.length; i++) {
      expect(reached[i] - reached[i - 1]).toBeGreaterThan(20);
      expect(reached[i] - reached[i - 1]).toBeLessThan(250);
    }
    runYears(g, 150); // research past the last era neither stalls nor overflows
    expect(c.era).toBe(MAX_ERA);
    expect(g.errorCount).toBe(0);
    for (const v of Object.values(c.values)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
  });

  it('lets a backward people in an advanced world catch up', () => {
    const run = (leaderEra: number): number => {
      const { g } = bigPeople(85, leaderEra);
      const poor = g.ctx.api.culture.createCulture({ originX: 50, originY: 50 });
      const realm = mkRealm(g, poor.id);
      mkSettlement(g, realm, 50, 50, 1500, { [poor.id]: 1 });
      runYears(g, 150);
      return poor.era;
    };
    // no contact at all: only a world that has reached the machine ages spreads its knowledge this far
    expect(run(8)).toBeGreaterThan(run(0));
  });
});

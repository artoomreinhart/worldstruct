import { describe, expect, it } from 'vitest';
import { MOD_KEYS } from '../core/api';
import { Biome } from '../core/constants';
import { INNOVATIONS, TRADITIONS } from './catalog';
import { makeGame } from './testutil';

describe('culture creation', () => {
  it('root cultures are distinct and well-formed', () => {
    const g = makeGame(2);
    const api = g.ctx.api.culture;
    let events = 0;
    g.ctx.events.on('cultureCreated', () => events++);
    const cs = Array.from({ length: 14 }, (_, i) => api.createCulture({ originX: 6 + (i % 7) * 5, originY: 6 + Math.floor(i / 7) * 20 }));
    expect(events).toBe(14);
    for (const c of cs) {
      expect(g.world.cultures.get(c.id)).toBe(c);
      expect(c.heritageId).toBe(c.id);
      expect(c.parentId).toBeNull();
      expect(c.era).toBe(0);
      expect(c.traditions.length).toBeGreaterThanOrEqual(1);
      expect(c.traditions.length).toBeLessThanOrEqual(2);
      for (const k of Object.values(c.values)) expect(Math.abs(k)).toBeLessThanOrEqual(1);
      expect(c.skinTone).toBeGreaterThanOrEqual(0);
      expect(c.skinTone).toBeLessThanOrEqual(1);
    }
    expect(new Set(cs.map((c) => c.name)).size).toBe(14);
    expect(new Set(cs.map((c) => c.color)).size).toBe(14);
    expect(new Set(cs.map((c) => c.ext.lang.arch)).size).toBeGreaterThanOrEqual(8);
  });

  it('climate shapes ethos, architecture and skin', () => {
    const g = makeGame(4, 64);
    const w = g.world;
    const paint = (x0: number, biome: number, temp: number, moist: number) => {
      for (let y = 4; y < 20; y++) {
        for (let x = x0; x < x0 + 12; x++) {
          const i = y * w.width + x;
          w.biome[i] = biome;
          w.temperature[i] = temp;
          w.moisture[i] = moist;
        }
      }
    };
    paint(4, Biome.Desert, 210, 20);
    paint(18, Biome.Steppe, 130, 70);
    paint(32, Biome.Taiga, 40, 120);
    paint(46, Biome.Rainforest, 200, 240);
    const style: Record<string, number> = { adobe: 0, yurt: 0, nordic: 0, jungle: 0 };
    const want: [number, string][] = [[10, 'adobe'], [24, 'yurt'], [38, 'nordic'], [52, 'jungle']];
    let nomads = 0;
    let skinHot = 0;
    let skinCold = 0;
    for (let rep = 0; rep < 30; rep++) {
      for (const [x, st] of want) {
        const c = g.ctx.api.culture.createCulture({ originX: x, originY: 12 });
        if (c.archStyle === st || (st === 'nordic' && c.archStyle === 'timber')) style[st]++;
        if (st === 'yurt' && c.ethos === 'nomadic') nomads++;
        if (st === 'adobe') skinHot += c.skinTone;
        if (st === 'nordic') skinCold += c.skinTone;
      }
    }
    expect(style.adobe).toBeGreaterThan(20);
    expect(style.yurt).toBeGreaterThan(20);
    expect(style.nordic).toBeGreaterThan(20);
    expect(style.jungle).toBeGreaterThan(20);
    expect(nomads).toBeGreaterThan(8);
    expect(skinHot).toBeGreaterThan(skinCold + 3);
  });

  it('a typical temperate spread uses several styles', () => {
    const g = makeGame(9);
    const styles = new Set<string>();
    for (let i = 0; i < 14; i++) styles.add(g.ctx.api.culture.createCulture({ originX: 10 + i, originY: 10 }).archStyle);
    expect(styles.size).toBeGreaterThanOrEqual(3);
  });

  it('child shares heritage, hybrid blends; acceptance behaves', () => {
    const g = makeGame(3);
    const api = g.ctx.api.culture;
    const a = api.createCulture({ originX: 10, originY: 10 });
    const b = api.createCulture({ originX: 30, originY: 30 });
    a.innovations.push('agriculture', 'pottery');
    a.era = 1;
    const child = api.createCulture({ originX: 12, originY: 12, parentId: a.id });
    const grand = api.createCulture({ originX: 14, originY: 14, parentId: child.id });
    const hyb = api.createCulture({ originX: 20, originY: 20, parentId: a.id, hybridWithId: b.id });
    expect(child.heritageId).toBe(a.id);
    expect(child.parentId).toBe(a.id);
    expect(child.era).toBe(1);
    expect(child.innovations).toEqual(a.innovations);
    expect(grand.heritageId).toBe(a.id);
    expect(hyb.era).toBe(1);
    expect(api.acceptance(a.id, a.id)).toBe(1);
    const ac = api.acceptance(a.id, child.id);
    const ag = api.acceptance(a.id, grand.id);
    const ab = api.acceptance(a.id, b.id);
    expect(ac).toBeGreaterThanOrEqual(0.5);
    expect(ac).toBeLessThanOrEqual(0.9);
    expect(ag).toBeLessThan(ac);
    expect(ag).toBeGreaterThanOrEqual(0.5);
    expect(ab).toBeGreaterThanOrEqual(0.1);
    expect(ab).toBeLessThanOrEqual(0.4);
    expect(api.acceptance(hyb.id, a.id)).toBeGreaterThan(0.8);
    expect(api.acceptance(hyb.id, b.id)).toBeGreaterThan(0.8);
    expect(api.acceptance(999999, a.id)).toBeLessThan(0.5);
  });
});

describe('modifiers & catalogues', () => {
  it('modifier is finite for every key and responds to innovations', () => {
    const g = makeGame(5);
    const api = g.ctx.api.culture;
    const c = api.createCulture({ originX: 10, originY: 10 });
    for (const k of MOD_KEYS) expect(Number.isFinite(api.modifier(c.id, k))).toBe(true);
    const before = api.modifier(c.id, 'techSpeed');
    c.innovations.push('writing');
    expect(api.modifier(c.id, 'techSpeed')).toBeCloseTo(before + 0.1, 5);
    const n0 = api.modifier(c.id, 'navalRange');
    c.innovations.push('sailing');
    expect(api.modifier(c.id, 'navalRange')).toBeGreaterThan(n0);
    expect(api.modifier(12345, 'popGrowth')).toBe(0);
  });

  it('mature cultures stay within sane magnitudes', () => {
    const g = makeGame(6);
    const api = g.ctx.api.culture;
    const c = api.createCulture({ originX: 10, originY: 10 });
    c.innovations = INNOVATIONS.map((i) => i.id);
    c.traditions = TRADITIONS.slice(0, 5).map((t) => t.id);
    for (const k of MOD_KEYS) {
      expect(Math.abs(api.modifier(c.id, k))).toBeLessThanOrEqual(k === 'navalRange' ? 1.0001 : 0.8001);
    }
  });

  it('catalogues are complete and info lookups never throw', () => {
    const api = makeGame(1).ctx.api.culture;
    expect(TRADITIONS.length).toBeGreaterThanOrEqual(25);
    expect(INNOVATIONS.length).toBeGreaterThanOrEqual(30);
    for (const t of TRADITIONS) expect(api.traditionInfo(t.id).name).toBe(t.name);
    for (const i of INNOVATIONS) expect(api.innovationInfo(i.id).name).toBe(i.name);
    for (const e of ['warlike', 'spiritual', 'mercantile', 'communal', 'scholarly', 'stoic', 'courtly', 'nomadic', 'seafaring']) {
      expect(api.ethosInfo(e).desc.length).toBeGreaterThan(5);
    }
    expect(api.traditionInfo('nope').name).toBeTruthy();
    expect(api.innovationInfo('nope').id).toBe('nope');
    expect(api.ethosInfo('nope').id).toBe('nope');
    expect(api.eraName(0)).toBe('Stone Age');
    expect(api.eraName(5)).toBe('Renaissance');
    expect(api.eraName(99)).toBeTruthy();
    const naval = INNOVATIONS.filter((i) => i.fx.navalRange).map((i) => i.id);
    expect(naval).toContain('sailing');
    expect(naval).toContain('navigation');
  });

  it('modifier is a cheap hot path', () => {
    const g = makeGame(7);
    const api = g.ctx.api.culture;
    const c = api.createCulture({ originX: 10, originY: 10 });
    const t = performance.now();
    let s = 0;
    for (let i = 0; i < 300000; i++) s += api.modifier(c.id, MOD_KEYS[i % MOD_KEYS.length]);
    expect(performance.now() - t).toBeLessThan(500);
    expect(Number.isFinite(s)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { makeGame } from './testutil';

function mk(seed: number, n: number) {
  const g = makeGame(seed);
  const api = g.ctx.api.culture;
  const cs = [];
  for (let i = 0; i < n; i++) cs.push(api.createCulture({ originX: 10 + i * 3, originY: 10 + i * 2 }));
  return { g, api, cs };
}

const WORD = /^[A-Z][a-z']+$/;
const tripleLetter = /(.)\1\1/;
const badCluster = /[^aeiouy']{4,}/i;
const badVowels = /[aeiouy]{4,}/i;

function checkName(n: string) {
  expect(n).toMatch(WORD);
  expect(n.length).toBeGreaterThanOrEqual(3);
  expect(n.length).toBeLessThanOrEqual(13);
  expect(n.toLowerCase()).not.toMatch(tripleLetter);
  expect(n).not.toMatch(badCluster);
  expect(n).not.toMatch(badVowels);
  expect((n.match(/'/g) ?? []).length).toBeLessThanOrEqual(1);
}

describe('names', () => {
  it('generates pronounceable, distinct, related names', () => {
    const { api, cs } = mk(7, 6);
    const sets: Set<string>[] = [];
    for (const c of cs) {
      const males = new Set<string>();
      const females = new Set<string>();
      const places = new Set<string>();
      for (let i = 0; i < 60; i++) {
        males.add(api.personName(c.id, 'm'));
        females.add(api.personName(c.id, 'f'));
        places.add(api.name(c.id, 'place'));
      }
      const dyn = [0, 1, 2, 3].map(() => api.name(c.id, 'dynasty'));
      const deity = [0, 1, 2, 3].map(() => api.name(c.id, 'deity'));
      const realm = [0, 1, 2, 3].map(() => api.name(c.id, 'realm'));
      const word = [0, 1].map(() => api.name(c.id, 'word'));
      console.log(
        `${c.name} [${c.ethos}/${c.archStyle}/${c.ext.lang.arch}]\n  m: ${[...males].slice(0, 7).join(', ')}\n  f: ${[...females].slice(0, 7).join(', ')}\n  place: ${[...places].slice(0, 7).join(', ')}\n  dyn: ${dyn.join(', ')}  deity: ${deity.join(', ')}  realm: ${realm.join(', ')}  word: ${word.join(', ')}`,
      );
      const all = [...males, ...females, ...places, ...dyn, ...deity, ...realm, ...word, c.name];
      for (const n of all) checkName(n);
      let ok = 0;
      for (const n of [...males, ...females, ...places]) if (n.length >= 4 && n.length <= 10) ok++;
      expect(ok / (males.size + females.size + places.size)).toBeGreaterThan(0.93);
      sets.push(new Set([...males, ...females, ...places]));
    }
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        let common = 0;
        for (const n of sets[i]) if (sets[j].has(n)) common++;
        expect(common / Math.min(sets[i].size, sets[j].size)).toBeLessThan(0.1);
      }
    }
  });

  it('reuses a stock of person names so regnal numbers can happen', () => {
    const { api, cs } = mk(3, 1);
    const seen = new Map<string, number>();
    for (let i = 0; i < 200; i++) {
      const n = api.personName(cs[0].id, 'm');
      seen.set(n, (seen.get(n) ?? 0) + 1);
    }
    expect(Math.max(...seen.values())).toBeGreaterThanOrEqual(4);
    expect(cs[0].ext.pool.m.length).toBeLessThanOrEqual(40);
  });

  it('male and female names differ in endings', () => {
    const { api, cs } = mk(11, 3);
    for (const c of cs) {
      const m = new Set(Array.from({ length: 40 }, () => api.personName(c.id, 'm')));
      const f = new Set(Array.from({ length: 40 }, () => api.personName(c.id, 'f')));
      let both = 0;
      for (const n of m) if (f.has(n)) both++;
      expect(both).toBeLessThan(3);
    }
  });

  it('child cultures sound related to the parent, hybrids mix', () => {
    const { api, cs, g } = mk(5, 2);
    const child = api.createCulture({ originX: 30, originY: 30, parentId: cs[0].id });
    const hyb = api.createCulture({ originX: 20, originY: 20, parentId: cs[0].id, hybridWithId: cs[1].id });
    for (const c of [cs[0], child, hyb]) {
      console.log(`${c.name} ${c.ext.lang.arch} shifts=${c.ext.lang.shifts}: ${Array.from({ length: 6 }, () => api.personName(c.id, 'm')).join(', ')} | ${Array.from({ length: 4 }, () => api.name(c.id, 'place')).join(', ')}`);
    }
    expect(child.heritageId).toBe(cs[0].heritageId);
    expect(hyb.ext.hybridWith).toBe(cs[1].id);
    expect(g.world.cultures.size).toBe(4);
  });

  it('many seeds never produce ugly names', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const { api, cs } = mk(seed, 8);
      for (const c of cs) {
        for (let i = 0; i < 30; i++) {
          checkName(api.personName(c.id, i % 2 ? 'm' : 'f'));
          checkName(api.name(c.id, 'place'));
        }
        const ch = api.createCulture({ originX: 5, originY: 5, parentId: c.id });
        for (let i = 0; i < 10; i++) checkName(api.personName(ch.id, 'm'));
        checkName(ch.name);
      }
    }
  });
});

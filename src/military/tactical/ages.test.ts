import { describe, expect, it } from 'vitest';
import { MAX_ERA, MAX_TECH_AGE, PROJECTILE_KINDS, techAgeOfEra, UNIT_NAMES, type ProjectileKind } from '../../core/constants';
import { deserializeWorld, serializeWorld } from '../../core/save';
import type { Battle, Regiment, RegimentKind } from '../../core/types';
import { realmBaseQuality } from '../armies';
import { ax, buildHash, createMil } from '../mil';
import { makeCharacter, makeRealm, makeSettlement, setup, type Kit } from '../testkit';
import { agePower, marchFactor, wallsAgainst } from '../tech';
import { setStepObserver, startAssault } from './index';
import { matchup, simulate } from './preview';
import { missileKills } from './resolve';
import { newBattleExtForTest } from './testutil';
import { KINDS } from './stats';
import { unitStats } from './units';

const AGES = [0, 1, 2, 3, 4, 5];

function duel(aEra: number, dEra: number, men = 3500, burn = 0): Kit {
  const k = setup();
  const w = k.world;
  for (let i = 0; i < burn * 7; i++) k.game.ctx.rng.next();
  w.cultures.set(1, { id: 1, era: aEra, ethos: 'warlike', traditions: [], innovations: ['horse_riding'], extinctTick: null } as any);
  w.cultures.set(2, { id: 2, era: dEra, ethos: 'courtly', traditions: [], innovations: ['horse_riding'], extinctTick: null } as any);
  const ra = makeRealm(w, 1, 'Avaria', { cultureId: 1 });
  const rd = makeRealm(w, 2, 'Zulhai', { cultureId: 2 });
  makeSettlement(w, ra, 11, 10, 10, { manpower: 0 });
  makeSettlement(w, rd, 21, 30, 30, { manpower: 0 });
  const war = k.mil.declareWar(1, 2, { kind: 'conquest', targetSettlementIds: [21], claimantId: null })!;
  k.mil.spawnArmy({ realmId: 1, x: 24, y: 24, soldiers: men, homeSettlementId: 11, warId: war.id, leaderId: null });
  k.mil.spawnArmy({ realmId: 2, x: 25, y: 24, soldiers: men, homeSettlementId: 21, warId: war.id, leaderId: null });
  return k;
}

const firstBattle = (k: Kit): Battle => {
  k.run(1);
  return [...k.world.battles.values()][0];
};

describe('tech ages: regiments', () => {
  it('equips every regiment for its army culture and names later ages from UNIT_NAMES', () => {
    for (let era = 0; era <= MAX_ERA; era++) {
      const age = techAgeOfEra(era);
      const b = firstBattle(duel(era, era));
      expect(b.regiments.length).toBeGreaterThan(8);
      for (const r of b.regiments) {
        expect(r.age).toBe(age);
        if (age > 0) expect(r.name.endsWith(UNIT_NAMES[r.kind][age])).toBe(true);
      }
      if (age > 0) {
        // a combined-arms force fields the shock arm and artillery without having tamed horses first
        const kinds = new Set(b.regiments.map((r) => r.kind));
        for (const kind of ['infantry', 'spearmen', 'archers', 'skirmishers', 'cavalry'] as RegimentKind[]) expect(kinds.has(kind)).toBe(true);
      }
    }
  });

  it('keeps the classic names before the Industrial Age', () => {
    const names = firstBattle(duel(4, 4)).regiments.map((r) => r.name).join('|');
    expect(names).toMatch(/Pikes|Men-at-Arms|Lancers|Bowmen/);
  });

  it('mixes ages in one battle, widens the field, and names the general and the garrison by age', () => {
    const classic = firstBattle(duel(5, 5));
    const mixed = firstBattle(duel(10, 3));
    for (const r of mixed.regiments) expect(r.age).toBe(r.side === (mixed.sides[0].realmId === 1 ? 0 : 1) ? 5 : 0);
    expect(mixed.radius).toBeGreaterThan(classic.radius * 1.25);

    const k = duel(8, 8, 900);
    makeCharacter(k.world, 500, 1, 12);
    (k.game.ctx.api.characters as any).fullName = () => 'President Aldric';
    const a = [...k.world.armies.values()].find((x) => x.realmId === 1)!;
    a.leaderId = 500;
    const general = firstBattle(k).regiments.find((r) => r.hasGeneral)!;
    expect(general.name).toBe('Cyber Commandos of President Aldric');

    const g = duel(7, 7, 900);
    const s = g.world.settlements.get(21)!;
    s.garrison = 300;
    s.fortLevel = 2;
    const army = [...g.world.armies.values()].find((x) => x.realmId === 1)!;
    for (const x of [...g.world.armies.values()]) if (x !== army) g.world.armies.delete(x.id);
    army.x = army.px = s.x - 2;
    army.y = army.py = s.y;
    const m = createMil(g.game.ctx);
    buildHash(m);
    const b = startAssault(m, [army], s, [...g.world.wars.values()][0], 'attacker')!;
    const wall = b.regiments.filter((r) => r.side === 1);
    expect(wall.length).toBeGreaterThan(1);
    for (const r of wall) {
      expect(r.age).toBe(2);
      expect(r.name).toContain(UNIT_NAMES[r.kind][2]);
    }
  });

  it('gives every role in every age a known projectile', () => {
    for (const age of AGES) {
      for (const kind of KINDS) {
        const s = unitStats(kind, age);
        expect(PROJECTILE_KINDS).toContain(s.proj);
        if (age === 0) expect(s.proj).toBe('arrow');
        else {
          expect(s.proj).not.toBe('arrow');
          expect(s.range).toBeGreaterThan(1.4);
          expect(s.ammo).toBeGreaterThanOrEqual(24);
        }
      }
    }
    const proj = (kind: RegimentKind, age: number): ProjectileKind => unitStats(kind, age).proj;
    expect([proj('infantry', 1), proj('archers', 1), proj('cavalry', 2)]).toEqual(['bullet', 'shell', 'shell']);
    expect([proj('archers', 3), proj('spearmen', 3)]).toEqual(['rocket', 'rocket']);
    expect([proj('infantry', 4), proj('archers', 4), proj('infantry', 5), proj('cavalry', 5)]).toEqual(['laser', 'plasma', 'plasma', 'plasma']);
    for (const age of [1, 2, 3, 4, 5]) expect(unitStats('archers', age).range).toBeGreaterThan(unitStats('infantry', age).range * 1.8);
    expect(MAX_TECH_AGE).toBe(5);
  });

  it('looses the projectiles of the shooters age in a real battle', () => {
    const expected: ProjectileKind[][] = [
      ['arrow'],
      ['bullet', 'shell'],
      ['bullet', 'shell'],
      ['bullet', 'shell', 'rocket'],
      ['laser', 'plasma'],
      ['laser', 'plasma'],
    ];
    for (const age of AGES) {
      const seen = new Set<string>();
      let most = 0;
      simulate({
        seed: 2,
        preset: 'even',
        terrain: 'flat',
        attAge: age,
        defAge: age,
        observer: (b) => {
          most = Math.max(most, b.volleys.length);
          for (const v of b.volleys) seen.add(v.proj!);
        },
      });
      setStepObserver(null);
      for (const p of seen) expect(expected[age]).toContain(p);
      for (const p of expected[age]) expect(seen.has(p)).toBe(true);
      expect(most).toBeLessThanOrEqual(age === 0 ? 16 : 32);
    }
  });
});

describe('tech ages: counters', () => {
  const mk = (kind: RegimentKind, age: number, side: 0 | 1, x: number): Regiment => ({
    id: x * 10 + side + 1,
    armyId: 1,
    realmId: 1,
    side,
    kind,
    name: 'r',
    men: 200,
    startMen: 200,
    morale: 70,
    fatigue: 0,
    x,
    y: 24,
    facing: 0,
    frontage: 1.4,
    state: 'shooting',
    targetId: null,
    hasGeneral: false,
    kills: 0,
    age,
  });

  it('anti-armour and machine guns hunt vehicles, armour shrugs off rifles, guns cannot hit aircraft', () => {
    const k = setup();
    const be = newBattleExtForTest();
    const e = { ...be.regs[0], still: 0 };
    const kills = (shooter: RegimentKind, sa: number, target: RegimentKind, ta: number): number =>
      missileKills({ w: k.world, be, shooter: mk(shooter, sa, 0, 22), target: mk(target, ta, 1, 24), es: e, et: e, dist: 1.5 });
    for (const age of [2, 3, 4, 5]) {
      const rifles = kills('infantry', age, 'cavalry', age);
      expect(kills('spearmen', age, 'cavalry', age)).toBeGreaterThan(rifles * 4);
      expect(rifles).toBeLessThan(kills('infantry', age, 'infantry', age) * 0.4);
      // the shock arm duels other armour far better than riflemen can
      expect(kills('cavalry', age, 'cavalry', age)).toBeGreaterThan(rifles * 2.5);
      expect(kills('archers', age, 'horse_archers', age)).toBeLessThan(kills('archers', age, 'infantry', age) * 0.2);
      expect(kills('spearmen', age, 'horse_archers', age)).toBeGreaterThan(kills('infantry', age, 'horse_archers', age) * 2);
    }
    // grenadiers and machine gunners against horsemen
    expect(kills('spearmen', 1, 'cavalry', 0)).toBeGreaterThan(kills('infantry', 1, 'cavalry', 0) * 1.5);
    expect(kills('spearmen', 2, 'cavalry', 1)).toBeGreaterThan(kills('infantry', 2, 'cavalry', 1) * 2);
    // arrows barely scratch a tank
    expect(kills('archers', 0, 'cavalry', 2)).toBeLessThan(kills('archers', 0, 'infantry', 2) * 0.25);
  });

  it('never pins fliers in close combat, and fights mostly with fire from the Industrial Age on', () => {
    const meleeShare = (age: number): number => {
      let melee = 0;
      let all = 0;
      for (let seed = 1; seed <= 4; seed++) {
        simulate({
          seed,
          preset: 'horde',
          terrain: 'flat',
          attAge: age,
          defAge: age,
          observer: (b) => {
            for (const r of b.regiments) {
              if (r.state === 'gone' || r.state === 'routing') continue;
              all++;
              if (r.state !== 'melee') continue;
              melee++;
              expect(unitStats(r.kind, r.age).mobility).not.toBe('air');
            }
          },
        });
        setStepObserver(null);
      }
      return melee / all;
    };
    const classic = meleeShare(0);
    for (const age of [1, 3, 5]) expect(meleeShare(age)).toBeLessThan(classic * 0.65);
  });
});

describe('tech ages: balance', () => {
  const N = 20;

  it.each(AGES)('even armies of age %i fight a battle of classic length and cost', (age) => {
    const m = matchup({ preset: 'even', terrain: 'flat', attAge: age, defAge: age }, N);
    expect(m.days).toBeGreaterThan(8);
    expect(m.days).toBeLessThan(17);
    expect(m.daysRange[0]).toBeGreaterThan(6);
    expect(m.winnerLoss).toBeGreaterThan(0.14);
    expect(m.winnerLoss).toBeLessThan(0.35);
    expect(m.loserLoss).toBeGreaterThan(0.25);
    expect(m.loserLoss).toBeLessThan(0.5);
    expect(m.wins).toBeGreaterThanOrEqual(3);
    expect(m.wins).toBeLessThanOrEqual(N - 2);
    expect(m.timeouts).toBeLessThanOrEqual(2);
  }, 60_000);

  /** Wins and loss shares of the newer side over both roles; `mul` scales the older army. */
  const gap = (newer: number, older: number, mul = 1, n = 8) => {
    const att = matchup({ preset: 'even', terrain: 'flat', attAge: newer, defAge: older, defMul: mul }, n);
    const def = matchup({ preset: 'even', terrain: 'flat', attAge: older, defAge: newer, attMul: mul }, n);
    return {
      share: (att.wins + (n - def.wins)) / (2 * n),
      newerLoss: (att.sideLoss[0] + def.sideLoss[1]) / 2,
      olderLoss: (att.sideLoss[1] + def.sideLoss[0]) / 2,
    };
  };

  it.each([1, 2, 3, 4, 5])('age %i beats the one before clearly at even numbers, but not against three to one', (age) => {
    const even = gap(age, age - 1);
    expect(even.share).toBeGreaterThanOrEqual(0.9);
    expect(even.newerLoss).toBeLessThan(0.25);
    expect(even.olderLoss).toBeGreaterThan(even.newerLoss * 2);
    expect(gap(age, age - 1, 3).share).toBeLessThanOrEqual(0.15);
  }, 60_000);

  it('three or more ages of advantage is overwhelming, even outnumbered two to one', () => {
    for (const [newer, older] of [[3, 0], [4, 1], [5, 2], [5, 0]]) {
      const g = gap(newer, older, 1, 5);
      expect(g.share).toBe(1);
      expect(g.newerLoss).toBeLessThan(0.1);
      expect(gap(newer, older, 2, 5).share).toBeGreaterThanOrEqual(0.9);
    }
  }, 60_000);
});

describe('tech ages: determinism and strategy', () => {
  const snapshot = (b: Battle): string => JSON.stringify([b.step, b.winner, b.regiments, b.volleys]);

  it.each([1, 3, 5])('replays an age %i battle exactly from the same seed', (age) => {
    const a = simulate({ seed: 7, preset: 'big', terrain: 'forest', attAge: age, defAge: age });
    const b = simulate({ seed: 7, preset: 'big', terrain: 'forest', attAge: age, defAge: age });
    expect(snapshot(a)).toBe(snapshot(b));
  });

  it('continues a late-age battle identically after a save and load', () => {
    const k = duel(10, 9, 1200);
    k.run(5);
    const copy = setup(deserializeWorld(serializeWorld(k.world)));
    const id = [...k.world.battles.keys()][0];
    for (let day = 0; day < 6; day++) {
      k.run(1);
      copy.run(1);
      expect(snapshot(copy.world.battles.get(id)!)).toBe(snapshot(k.world.battles.get(id)!));
    }
  });

  it('keeps army quality sane in late eras and lets tech age carry strength, speed and siegecraft', () => {
    const k = duel(10, 5, 800);
    const m = createMil(k.game.ctx);
    const [stellar, renaissance] = [k.world.realms.get(1), k.world.realms.get(2)];
    expect(realmBaseQuality(m, stellar)).toBeCloseTo(realmBaseQuality(m, renaissance), 6);
    expect(realmBaseQuality(m, stellar)).toBeLessThanOrEqual(1.4001);
    const [a, d] = [...k.world.armies.values()];
    expect(ax(a).tech).toBe(5);
    expect(ax(d).tech).toBe(0);
    expect(a.quality).toBeLessThan(1.6);
    expect(k.mil.strength(1)).toBeGreaterThan(k.mil.strength(2) * 3);
    expect(agePower(0)).toBe(1);
    expect(marchFactor(0)).toBe(1);
    expect(marchFactor(5)).toBeGreaterThan(1.3);
    expect(marchFactor(5)).toBeLessThanOrEqual(1.7);
    expect(wallsAgainst(4, 2, 2)).toBe(4);
    expect(wallsAgainst(4, 0, 3)).toBe(4);
    expect(wallsAgainst(4, 3, 0)).toBeLessThan(2);
  });

  it('lets a newer army storm walls that hold against its own age', () => {
    const wins = (attAge: number, defAge: number): number =>
      matchup({ preset: 'assault', terrain: 'flat', attAge, defAge, defMul: 6 }, 8).wins;
    for (const age of [1, 3, 5]) {
      expect(wins(age, age)).toBeLessThanOrEqual(5);
      expect(wins(age, age - 1)).toBeGreaterThanOrEqual(7);
    }
  }, 60_000);
});

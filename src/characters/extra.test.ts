import { describe, expect, it } from 'vitest';
import type { Id } from '../core/types';
import { setup } from './testkit';

function month(k: ReturnType<typeof setup>, n = 1): void {
  for (let i = 0; i < 30 * n; i++) k.game.step();
}

describe('schemes', () => {
  it('claim schemes add the target realm to character.claims', () => {
    const k = setup(40);
    const cu = k.addCulture();
    const re = k.addReligion();
    const ra = k.addRealm({ cultureId: cu, religionId: re, x: 10 });
    const rb = k.addRealm({ cultureId: cu, religionId: re, x: 18 });
    const king = k.crown(ra);
    k.crown(rb);
    king.scheme = { kind: 'claim', targetId: rb.id, progress: 99, secrecy: 80, startTick: 0 };
    month(k, 2);
    expect(king.claims).toContain(rb.id);
  });

  it('murder plots kill the target with the plotter as killer', () => {
    let murders = 0;
    for (let seed = 50; seed < 70 && murders === 0; seed++) {
      const k = setup(seed);
      const cu = k.addCulture();
      const re = k.addReligion();
      const realm = k.addRealm({ cultureId: cu, religionId: re });
      const king = k.crown(realm, 40);
      const plotter = k.api.createCharacter({ cultureId: cu, religionId: re, realmId: realm.id, age: 30, traits: ['sadistic', 'ambitious', 'deceitful'] });
      k.api.createCharacter({ cultureId: cu, religionId: re, realmId: realm.id, age: 30 });
      const died: any[] = [];
      k.ctx.events.on('characterDied', (e) => died.push(e));
      plotter.scheme = { kind: 'murder', targetId: king.id, progress: 99, secrecy: 100, startTick: 0 };
      month(k, 2);
      const d = died.find((e) => e.cause === 'murder');
      if (d) {
        murders++;
        expect(d.killerId).toBe(plotter.id);
        expect(d.characterId).toBe(king.id);
      }
    }
    expect(murders).toBeGreaterThan(0);
  });

  it('overthrow plots call politics.setRuler with reason coup', () => {
    let coup = 0;
    for (let seed = 80; seed < 100 && coup === 0; seed++) {
      const k = setup(seed);
      const cu = k.addCulture();
      const re = k.addReligion();
      const realm = k.addRealm({ cultureId: cu, religionId: re });
      k.crown(realm, 40);
      realm.legitimacy = 10;
      const rebel = k.api.createCharacter({ cultureId: cu, religionId: re, realmId: realm.id, age: 30, traits: ['ambitious'], skillBonus: { martial: 8, intrigue: 8 } });
      const reasons: string[] = [];
      k.ctx.events.on('rulerChanged', (e) => reasons.push(e.reason));
      rebel.scheme = { kind: 'overthrow', targetId: realm.id, progress: 99, secrecy: 100, startTick: 0 };
      month(k, 2);
      if (reasons.includes('coup')) {
        coup++;
        expect(realm.rulerId).toBe(rebel.id);
        expect(k.api.fullName(rebel.id)).toMatch(/^King|^Queen/);
      }
    }
    expect(coup).toBeGreaterThan(0);
  });
});

describe('hygiene and caches', () => {
  it('prunes old unimportant dead characters and scrubs references', () => {
    const k = setup(41);
    const cu = k.addCulture();
    const re = k.addReligion();
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    k.crown(realm);
    const dyn = k.api.createDynasty(cu, null);
    const old = k.api.createCharacter({ cultureId: cu, religionId: re, age: 40, dynastyId: dyn.id });
    const other = k.api.createCharacter({ cultureId: cu, religionId: re, age: 40, dynastyId: dyn.id });
    const parent = k.api.createCharacter({ cultureId: cu, religionId: re, age: 60, dynastyId: dyn.id });
    const kid = k.api.createCharacter({ cultureId: cu, religionId: re, age: 30, dynastyId: dyn.id, fatherId: parent.id });
    k.api.addOpinion(other.id, old.id, 20);
    k.api.kill(old.id, 'illness');
    k.api.kill(parent.id, 'old_age');
    k.game.world.tick = 100 * 360 - 1;
    k.game.step();
    const w = k.game.world;
    expect(w.characters.has(old.id)).toBe(false);
    expect(other.relations[old.id]).toBeUndefined();
    expect(dyn.memberIds).not.toContain(old.id);
    expect(w.characters.has(parent.id)).toBe(true); // parent of a living character
    expect(kid.fatherId).toBe(parent.id);
  });

  it('rebuilds caches on worldReady and respects directly inserted characters', () => {
    const k = setup(42);
    const cu = k.addCulture();
    const re = k.addReligion();
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    const c = k.api.createCharacter({ cultureId: cu, religionId: re, age: 30, realmId: realm.id });
    k.ctx.events.emit('worldReady', {});
    expect(k.api.courtOf(realm.id).map((x) => x.id)).toContain(c.id);
    const clone = { ...c, id: 999999 as Id, spouseIds: [], childIds: [], relations: {}, ext: {} };
    k.game.world.characters.set(clone.id, clone);
    expect(k.api.courtOf(realm.id).map((x) => x.id)).toContain(999999);
  });

  it('plague in the capital kills courtiers', () => {
    const k = setup(43);
    const cu = k.addCulture();
    const re = k.addReligion();
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    k.crown(realm);
    for (let i = 0; i < 30; i++) k.api.createCharacter({ cultureId: cu, religionId: re, realmId: realm.id, age: 30 });
    const settlement = k.game.world.settlements.get(realm.capitalId)!;
    settlement.plague = { name: 'Red Death', severity: 1, untilTick: 360 * 5 };
    const causes: string[] = [];
    k.ctx.events.on('characterDied', (e) => causes.push(e.cause));
    month(k, 12);
    expect(causes.filter((c) => c === 'plague').length).toBeGreaterThan(2);
  });

  it('rulers get prestige and epithets over a long reign', () => {
    const k = setup(44);
    const cu = k.addCulture();
    const re = k.addReligion();
    const realm = k.addRealm({ cultureId: cu, religionId: re, rank: 3 });
    const king = k.crown(realm, 25, { traits: ['sadistic'] });
    for (let i = 0; i < 360 * 12; i++) {
      k.game.step();
      if (king.deathTick !== null) break;
    }
    expect(king.prestige).toBeGreaterThan(10);
    if (king.deathTick === null) expect(king.epithet).toBe('the Cruel');
  });
});

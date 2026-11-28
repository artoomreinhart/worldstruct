import { describe, expect, it } from 'vitest';
import type { Character, GenderLaw, Id, SuccessionLaw } from '../core/types';
import { ageOf } from '../core/util';
import { setup } from './testkit';
import { TRAITS } from './traits';

const SKILLS = ['diplomacy', 'martial', 'stewardship', 'intrigue', 'learning', 'prowess'] as const;

function plain(k: ReturnType<typeof setup>) {
  const cu = k.addCulture();
  const re = k.addReligion();
  return { cu, re };
}

describe('createCharacter', () => {
  it('fills every field, keeps skills in range and traits consistent', () => {
    const k = setup(3);
    const { cu, re } = plain(k);
    const keys = [
      'id', 'name', 'epithet', 'sex', 'birthTick', 'deathTick', 'deathCause', 'dynastyId', 'fatherId', 'motherId', 'spouseIds', 'childIds',
      'cultureId', 'religionId', 'traits', 'skills', 'health', 'fertility', 'piety', 'prestige', 'stress', 'realmId', 'rulerOf', 'role',
      'armyId', 'relations', 'claims', 'scheme', 'mods', 'bio', 'portraitSeed', 'favorite', 'ext',
    ];
    for (let i = 0; i < 300; i++) {
      const c = k.api.createCharacter({ cultureId: cu, religionId: re, age: 18 + (i % 30) });
      for (const key of keys) expect(c).toHaveProperty(key);
      expect(c.name.length).toBeGreaterThan(0);
      for (const s of SKILLS) {
        expect(c.skills[s]).toBeGreaterThanOrEqual(0);
        expect(c.skills[s]).toBeLessThanOrEqual(20);
      }
      const pers = c.traits.filter((t) => TRAITS[t]?.group === 'personality');
      expect(pers.length).toBeGreaterThanOrEqual(3);
      expect(pers.length).toBeLessThanOrEqual(5);
      for (const t of c.traits) for (const o of TRAITS[t]?.opposites ?? []) expect(c.traits).not.toContain(o);
      expect(k.game.world.characters.get(c.id)).toBe(c);
      expect(ageOf(k.game.world, c)).toBe(18 + (i % 30));
      expect(c.health).toBeGreaterThan(0);
      expect(c.health).toBeLessThanOrEqual(10);
    }
  });

  it('children inherit the dynasty and sometimes congenital traits; children get personality gradually', () => {
    const k = setup(4);
    const { cu, re } = plain(k);
    const dyn = k.api.createDynasty(cu, null);
    const father = k.api.createCharacter({ cultureId: cu, religionId: re, dynastyId: dyn.id, sex: 'm', age: 30, traits: ['robust'] });
    const mother = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 28, traits: ['robust'] });
    let robust = 0;
    for (let i = 0; i < 100; i++) {
      const kid = k.api.createCharacter({ cultureId: cu, religionId: re, age: 3, fatherId: father.id, motherId: mother.id });
      expect(kid.dynastyId).toBe(dyn.id);
      expect(dyn.memberIds).toContain(kid.id);
      expect(father.childIds).toContain(kid.id);
      if (kid.traits.includes('robust')) robust++;
      expect(kid.traits.filter((t) => TRAITS[t]?.group === 'personality').length).toBe(0);
    }
    expect(robust).toBeGreaterThan(40);
    const teen = k.api.createCharacter({ cultureId: cu, religionId: re, age: 12 });
    expect(teen.traits.filter((t) => TRAITS[t]?.group === 'personality').length).toBe(2);
    expect(teen.traits.some((t) => TRAITS[t]?.group === 'education')).toBe(false);
  });

  it('takes the mother\'s dynasty under a female-led gender law', () => {
    const k = setup(5);
    const re = k.addReligion();
    const cu = k.addCulture('female_only');
    const realm = k.addRealm({ cultureId: cu, religionId: re, genderLaw: 'female_only' });
    const dm = k.api.createDynasty(cu, null);
    const df = k.api.createDynasty(cu, null);
    const mother = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', dynastyId: dm.id, age: 25, realmId: realm.id });
    const father = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'm', dynastyId: df.id, age: 27, realmId: realm.id });
    const kid = k.api.createCharacter({ cultureId: cu, religionId: re, age: 0, fatherId: father.id, motherId: mother.id });
    expect(kid.dynastyId).toBe(dm.id);
  });

  it('emits characterBorn only for age 0', () => {
    const k = setup(6);
    const { cu, re } = plain(k);
    const seen: Id[] = [];
    k.ctx.events.on('characterBorn', (e) => seen.push(e.characterId));
    k.api.createCharacter({ cultureId: cu, religionId: re, age: 20 });
    const baby = k.api.createCharacter({ cultureId: cu, religionId: re, age: 0 });
    expect(seen).toEqual([baby.id]);
  });
});

describe('traits and personality', () => {
  it('has at least 50 traits and the ids other modules need', () => {
    expect(Object.keys(TRAITS).length).toBeGreaterThanOrEqual(50);
    const k = setup();
    for (const id of ['genius', 'blessed', 'cursed', 'mad', 'wounded']) expect(k.api.traitInfo(id).name).not.toBe('');
    expect(TRAITS[('genius')]).toBeDefined();
    expect(k.api.traitInfo('nonsense_trait').id).toBe('nonsense_trait');
  });

  it('addTrait removes opposites and personality stays within -1..1', () => {
    const k = setup();
    const { cu, re } = plain(k);
    const c = k.api.createCharacter({ cultureId: cu, religionId: re, age: 30, traits: ['brave'] });
    k.api.addTrait(c.id, 'craven');
    expect(c.traits).toContain('craven');
    expect(c.traits).not.toContain('brave');
    for (const t of ['wrathful', 'arrogant', 'ambitious', 'sadistic', 'deceitful', 'mad', 'vengeful', 'greedy']) k.api.addTrait(c.id, t);
    const p = k.api.personality(c.id);
    for (const v of Object.values(p)) {
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(p.rationality).toBe(-1);
    k.api.removeTrait(c.id, 'mad');
    expect(k.api.personality(c.id).rationality).toBeGreaterThan(-1);
  });

  it('trait skill deltas apply and revert', () => {
    const k = setup();
    const { cu, re } = plain(k);
    const c = k.api.createCharacter({ cultureId: cu, religionId: re, age: 30, traits: [] });
    const before = c.skills.learning;
    k.api.addTrait(c.id, 'genius');
    expect(c.skills.learning).toBeGreaterThanOrEqual(before);
    k.api.removeTrait(c.id, 'genius');
    expect(c.skills.learning).toBe(before);
  });
});

describe('heirs', () => {
  function family(genderLaw: GenderLaw = 'equal') {
    const k = setup(8);
    const re = k.addReligion();
    const cu = k.addCulture();
    const realm = k.addRealm({ cultureId: cu, religionId: re, genderLaw });
    const dyn = k.api.createDynasty(cu, null);
    const mk = (name: string, sex: 'm' | 'f', age: number, fatherId: Id | null = null): Character => {
      const c = k.api.createCharacter({ cultureId: cu, religionId: re, dynastyId: dyn.id, sex, age, name, fatherId, realmId: realm.id });
      return c;
    };
    const grand = mk('Grand', 'm', 80);
    const R = mk('R', 'm', 50, grand.id);
    const S = mk('S', 'm', 45, grand.id);
    const C = mk('C', 'f', 25, R.id);
    const A = mk('A', 'm', 22, R.id);
    const B = mk('B', 'm', 18, R.id);
    const D = mk('D', 'f', 10, R.id);
    const A1 = mk('A1', 'm', 2, A.id);
    k.api.kill(grand.id, 'old_age');
    realm.rulerId = R.id;
    R.rulerOf = realm.id;
    const names = (ids: Id[]) => ids.map((i) => k.game.world.characters.get(i)!.name);
    const h = (law: SuccessionLaw, g: GenderLaw) => names(k.api.heirs(R.id, law, g));
    return { k, h, R, S, C, A, B, D, A1, realm, names };
  }

  it('primogeniture honours gender laws', () => {
    const { h } = family();
    expect(h('primogeniture', 'equal').slice(0, 6)).toEqual(['C', 'A', 'A1', 'B', 'D', 'S']);
    expect(h('primogeniture', 'male_preference').slice(0, 5)).toEqual(['A', 'A1', 'B', 'C', 'D']);
    expect(h('primogeniture', 'male_only')).toEqual(['A', 'A1', 'B', 'S']);
    expect(h('primogeniture', 'female_preference').slice(0, 2)).toEqual(['C', 'D']);
    expect(h('primogeniture', 'female_only')).toEqual(['C', 'D']);
  });

  it('ultimogeniture, seniority, partition', () => {
    const { h } = family();
    expect(h('ultimogeniture', 'equal').slice(0, 5)).toEqual(['D', 'B', 'A', 'A1', 'C']);
    expect(h('seniority', 'equal').slice(0, 4)).toEqual(['S', 'C', 'A', 'B']);
    expect(h('partition', 'equal')).toEqual(['C', 'A', 'B', 'D']);
    expect(h('partition', 'male_only')).toEqual(['A', 'B']);
  });

  it('pool laws return adult eligible pools', () => {
    const { h, k, realm, A, B } = family();
    expect(h('tanistry', 'equal').sort()).toEqual(['A', 'B', 'C', 'S']);
    expect(h('tanistry', 'male_only').sort()).toEqual(['A', 'B', 'S']);
    const strongest = h('strongest', 'equal');
    expect(strongest.sort()).toEqual(['A', 'B', 'C', 'S']);
    // best by martial + prowess comes first
    const order = k.api.heirs(A.id, 'strongest', 'equal');
    void order;
    realm.council.marshal = B.id;
    expect(h('elective', 'equal')).toContain('B');
    expect(h('open', 'equal')).toContain('B');
    expect(h('theocratic', 'equal').length).toBeGreaterThanOrEqual(0);
  });

  it('strongest sorts by martial + prowess', () => {
    const { k, R } = family();
    const ids = k.api.heirs(R.id, 'strongest', 'equal');
    const val = (id: Id) => {
      const c = k.game.world.characters.get(id)!;
      return c.skills.martial + c.skills.prowess;
    };
    for (let i = 1; i < ids.length; i++) expect(val(ids[i - 1])).toBeGreaterThanOrEqual(val(ids[i]));
  });

  it('skips the dead and passes through dead children to their lines', () => {
    const { k, h, A, C } = family();
    k.api.kill(A.id, 'illness');
    expect(h('primogeniture', 'equal').slice(0, 3)).toEqual(['C', 'A1', 'B']);
    k.api.kill(C.id, 'illness');
    expect(h('primogeniture', 'equal')).not.toContain('C');
  });
});

describe('kill', () => {
  it('emits once, widows the spouse and is ignored afterwards', () => {
    const k = setup(9);
    const { cu, re } = plain(k);
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    const a = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'm', age: 30, realmId: realm.id });
    const b = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 28, realmId: realm.id });
    expect(k.api.marry(a.id, b.id)).toBe(true);
    const deaths: any[] = [];
    k.ctx.events.on('characterDied', (e) => deaths.push(e));
    a.armyId = 5;
    k.api.kill(a.id, 'battle', null);
    k.api.kill(a.id, 'murder', b.id);
    expect(deaths.length).toBe(1);
    expect(deaths[0]).toEqual({ characterId: a.id, cause: 'battle', killerId: null });
    expect(a.deathCause).toBe('battle');
    expect(a.deathTick).not.toBeNull();
    expect(a.armyId).toBeNull();
    expect(b.spouseIds).not.toContain(a.id);
    expect(k.api.courtOf(realm.id).map((c) => c.id)).not.toContain(a.id);
    const bioLen = a.bio.length;
    const death = a.deathTick;
    for (let i = 0; i < 360 * 3; i++) k.game.step();
    expect(a.deathTick).toBe(death);
    expect(a.bio.length).toBe(bioLen);
    expect(deaths.filter((d) => d.characterId === a.id).length).toBe(1);
  });

  it('leaves rulerOf alone so politics can see the lost realm', () => {
    const k = setup(10);
    const { cu, re } = plain(k);
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    const r = k.crown(realm);
    let seen: number | null = -1;
    k.ctx.events.on('characterDied', (e) => (seen = k.game.world.characters.get(e.characterId)!.rulerOf));
    k.api.kill(r.id, 'illness');
    expect(seen).toBe(realm.id);
  });
});

describe('marriage', () => {
  it('links both sides, moves the spouse and emits characterMarried', () => {
    const k = setup(11);
    const { cu, re } = plain(k);
    const ra = k.addRealm({ cultureId: cu, religionId: re, x: 10 });
    const rb = k.addRealm({ cultureId: cu, religionId: re, x: 20 });
    const king = k.crown(ra, 30, { sex: 'm' });
    const princess = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 22, realmId: rb.id });
    const events: any[] = [];
    k.ctx.events.on('characterMarried', (e) => events.push(e));
    // strip household spouse so the king is free
    for (const sid of king.spouseIds.slice()) k.api.kill(sid, 'illness');
    expect(k.api.marry(king.id, princess.id)).toBe(true);
    expect(king.spouseIds).toContain(princess.id);
    expect(princess.spouseIds).toContain(king.id);
    expect(princess.realmId).toBe(ra.id);
    expect(events).toEqual([{ aId: king.id, bId: princess.id }]);
    expect(princess.bio.some((b) => b.text.includes('Marries'))).toBe(true);
    // monogamy: no second spouse
    const other = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 22, realmId: rb.id });
    expect(k.api.marry(king.id, other.id)).toBe(false);
    // siblings may not marry
    const sib1 = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'm', age: 20, fatherId: king.id });
    const sib2 = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 18, fatherId: king.id });
    expect(k.api.marry(sib1.id, sib2.id)).toBe(false);
  });

  it('polygamous faiths let rulers take extra spouses', () => {
    const k = setup(12);
    const re = k.addReligion('polygamy');
    const cu = k.addCulture();
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    const king = k.crown(realm, 35, { sex: 'm' });
    for (const sid of king.spouseIds.slice()) k.api.kill(sid, 'illness');
    const w1 = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 22, realmId: realm.id });
    const w2 = k.api.createCharacter({ cultureId: cu, religionId: re, sex: 'f', age: 23, realmId: realm.id });
    expect(k.api.marry(king.id, w1.id)).toBe(true);
    expect(k.api.marry(king.id, w2.id)).toBe(true);
    expect(king.spouseIds.length).toBe(2);
  });
});

describe('opinion', () => {
  it('kin > strangers, friends > rivals, shared virtues matter', () => {
    const k = setup(13);
    const { cu, re } = plain(k);
    const dyn = k.api.createDynasty(cu, null);
    const mk = (traits: string[], extra: object = {}) =>
      k.api.createCharacter({ cultureId: cu, religionId: re, age: 30, traits, ...extra });
    const father = mk(['honest'], { dynastyId: dyn.id, sex: 'm' });
    const son = mk(['honest'], { fatherId: father.id, age: 8 });
    const stranger = mk(['honest']);
    expect(k.api.opinion(son.id, father.id)).toBeGreaterThan(k.api.opinion(son.id, stranger.id));
    expect(k.api.opinion(father.id, son.id)).toBeGreaterThan(k.api.opinion(father.id, stranger.id));
    const me = mk(['brave', 'just']);
    const friend = mk(['brave', 'just']);
    const rival = mk(['craven', 'arbitrary']);
    k.api.addOpinion(me.id, friend.id, 30);
    k.api.addOpinion(me.id, rival.id, -30);
    expect(k.api.opinion(me.id, friend.id)).toBeGreaterThan(k.api.opinion(me.id, rival.id) + 40);
    expect(k.api.opinion(me.id, me.id)).toBe(0);
    for (const o of [k.api.opinion(me.id, rival.id), k.api.opinion(me.id, friend.id)]) {
      expect(o).toBeGreaterThanOrEqual(-100);
      expect(o).toBeLessThanOrEqual(100);
    }
    const heretic = k.api.createCharacter({ cultureId: cu, religionId: k.addReligion(), age: 30, traits: ['brave', 'just'] });
    expect(k.api.opinion(me.id, heretic.id)).toBeLessThan(k.api.opinion(me.id, stranger.id) + 20);
  });
});

describe('court', () => {
  it('builds a household, council and commander', () => {
    const k = setup(14);
    const { cu, re } = plain(k);
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    const ruler = k.crown(realm, 35);
    const court = k.api.courtOf(realm.id);
    expect(court.length).toBeGreaterThanOrEqual(4);
    expect(court.map((c) => c.id)).toContain(ruler.id);
    expect(ruler.role).toBe('ruler');
    const council = k.api.appointCouncil(realm.id);
    expect(Object.keys(council).length).toBeGreaterThanOrEqual(3);
    for (const id of Object.values(council)) expect(court.some((c) => c.id === id) || k.game.world.characters.has(id)).toBe(true);
    const cmd = k.api.pickCommander(realm.id);
    expect(cmd).not.toBeNull();
    const cc = k.game.world.characters.get(cmd!)!;
    expect(cc.realmId).toBe(realm.id);
    expect(cc.role === 'commander' || cc.role === 'ruler').toBe(true);
    expect(k.api.fullName(ruler.id)).toMatch(/^(King|Queen) /);
  });

  it('numbers rulers of the same name and shows epithets', () => {
    const k = setup(15);
    const { cu, re } = plain(k);
    const realm = k.addRealm({ cultureId: cu, religionId: re });
    const a = k.crown(realm, 40, { sex: 'f', name: 'Ysolde' });
    const dyn = a.dynastyId!;
    const b = k.api.createCharacter({ cultureId: cu, religionId: re, dynastyId: dyn, sex: 'f', age: 25, name: 'Ysolde', realmId: realm.id });
    k.ctx.api.politics.setRuler(realm.id, b.id, 'death');
    b.epithet = 'the Wise';
    expect(k.api.fullName(b.id)).toBe('Queen Ysolde II the Wise');
    const npc = k.api.createCharacter({ cultureId: cu, religionId: re, dynastyId: dyn, sex: 'm', age: 20, name: 'Aldric' });
    expect(k.api.fullName(npc.id)).toMatch(/^Aldric House/);
  });
});

describe('150 year simulation', () => {
  it('keeps courts populated and the world consistent', () => {
    const k = setup(21);
    const { game, ctx, api } = k;
    const world = game.world;
    const cultures = [k.addCulture(), k.addCulture('equal'), k.addCulture('female_preference')];
    const faiths = [k.addReligion(), k.addReligion('polygamy')];
    const laws: SuccessionLaw[] = ['primogeniture', 'ultimogeniture', 'seniority', 'partition', 'tanistry', 'primogeniture'];
    const realms = [];
    for (let i = 0; i < 10; i++) {
      const realm = k.addRealm({
        cultureId: cultures[i % 3], religionId: faiths[i % 2], x: 6 + (i % 5) * 8, y: 8 + Math.floor(i / 5) * 18,
        rank: 1 + (i % 4), succession: laws[i % laws.length], genderLaw: (['male_preference', 'equal', 'female_preference', 'male_only'] as GenderLaw[])[i % 4],
      });
      realms.push(realm);
    }
    // fake politics: succession on death
    let fallbacks = 0;
    ctx.events.on('characterDied', (e) => {
      const c = world.characters.get(e.characterId)!;
      if (c.rulerOf === null) return;
      const realm = world.realms.get(c.rulerOf)!;
      const list = api.heirs(c.id, realm.succession, realm.genderLaw).filter((id) => world.characters.get(id)!.deathTick === null);
      let next = list[0];
      if (next === undefined) {
        fallbacks++;
        const dyn = api.createDynasty(realm.cultureId, null);
        next = api.createCharacter({ cultureId: realm.cultureId, religionId: realm.religionId, dynastyId: dyn.id, age: 28, realmId: realm.id }).id;
      }
      ctx.api.politics.setRuler(realm.id, next, 'death');
    });
    let births = 0;
    let deaths = 0;
    let marriages = 0;
    ctx.events.on('characterBorn', () => births++);
    ctx.events.on('characterDied', () => deaths++);
    ctx.events.on('characterMarried', () => marriages++);
    for (const r of realms) k.crown(r, 30 + realms.indexOf(r));
    ctx.events.emit('worldReady', {});

    let minCourt = 99;
    let maxCourt = 0;
    let maxLiving = 0;
    const t0 = performance.now();
    for (let tick = 0; tick < 150 * 360; tick++) {
      game.step();
      if (tick % 360 === 359) {
        maxLiving = Math.max(maxLiving, [...world.characters.values()].filter((c) => c.deathTick === null).length);
        if (tick > 10 * 360) {
          for (const r of realms) {
            const n = api.courtOf(r.id).length;
            minCourt = Math.min(minCourt, n);
            maxCourt = Math.max(maxCourt, n);
          }
        }
      }
    }
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`150y sim: ${ms.toFixed(0)}ms, births ${births}, deaths ${deaths}, marriages ${marriages}, fallbacks ${fallbacks}, court ${minCourt}..${maxCourt}, maxLiving ${maxLiving}, chars ${world.characters.size}, rulerChanges ${k.rulerChanges}, murders ${(world.ext.characters as any).stats.murders}, coups ${(world.ext.characters as any).stats.coups}, pruned ${(world.ext.characters as any).stats.pruned}`);

    expect(game.errorCount).toBe(0);
    expect(births).toBeGreaterThan(100);
    expect(deaths).toBeGreaterThan(100);
    expect(marriages).toBeGreaterThan(30);
    expect(maxLiving).toBeLessThanOrEqual(1500);
    expect(minCourt).toBeGreaterThanOrEqual(3);
    expect(maxCourt).toBeLessThanOrEqual(26);
    expect(fallbacks).toBeLessThan(25);
    for (const r of realms) {
      const ruler = world.characters.get(r.rulerId!)!;
      expect(ruler.deathTick).toBeNull();
    }
    // consistency
    for (const c of world.characters.values()) {
      for (const sid of c.spouseIds) {
        const sp = world.characters.get(sid);
        expect(sp, `spouse ${sid} of ${c.id}`).toBeDefined();
        if (c.deathTick === null) {
          expect(sp!.deathTick).toBeNull();
          expect(sp!.spouseIds).toContain(c.id);
        }
      }
      for (const kid of c.childIds) expect(world.characters.has(kid)).toBe(true);
      if (c.fatherId !== null) expect(world.characters.has(c.fatherId)).toBe(true);
      if (c.motherId !== null) expect(world.characters.has(c.motherId)).toBe(true);
      if (c.dynastyId !== null) expect(world.dynasties.get(c.dynastyId)!.memberIds).toContain(c.id);
      for (const k2 in c.relations) expect(world.characters.has(+k2)).toBe(true);
      expect(c.bio.length).toBeLessThanOrEqual(30);
    }
    for (const d of world.dynasties.values()) for (const id of d.memberIds) expect(world.characters.has(id)).toBe(true);
  }, 120000);
});

describe('performance', () => {
  it('1500 living characters cost well under 0.5ms per tick', () => {
    const k = setup(31);
    const { game, api } = k;
    const cu = k.addCulture();
    const re = k.addReligion();
    for (let i = 0; i < 50; i++) {
      const realm = k.addRealm({ cultureId: cu, religionId: re, x: 4 + (i % 10) * 4, y: 4 + Math.floor(i / 10) * 8 });
      k.crown(realm, 30 + (i % 20));
      for (let j = 0; j < 22; j++) api.createCharacter({ cultureId: cu, religionId: re, realmId: realm.id });
    }
    let living = 0;
    for (const c of game.world.characters.values()) if (c.deathTick === null) living++;
    expect(living).toBeGreaterThan(1200);
    for (let i = 0; i < 360; i++) game.step(); // warm up
    const t0 = performance.now();
    const N = 720;
    for (let i = 0; i < N; i++) game.step();
    const per = (performance.now() - t0) / N;
    // eslint-disable-next-line no-console
    console.log(`characters: ${per.toFixed(3)} ms/tick with ~${living} living`);
    expect(per).toBeLessThan(0.5);
  }, 120000);
});

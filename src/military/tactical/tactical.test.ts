import { describe, expect, it } from 'vitest';
import { BATTLE_STEPS_PER_DAY } from '../../core/constants';
import { deserializeWorld, serializeWorld } from '../../core/save';
import type { Army, Battle, CasusBelli, Regiment, War } from '../../core/types';
import { battleAt, battleOfArmy } from '../../core/util';
import { buildHash, createMil } from '../mil';
import { makeCharacter, makeRealm, makeSettlement, setup, type Kit } from '../testkit';
import { startAssault } from './index';
import { bearingClass, meleeKills, meleeMoraleHit, missileKills } from './resolve';
import { isLandAt, standable } from './field';
import { newBattleExtForTest } from './testutil';

const cb = (kind: CasusBelli['kind'], targets: number[] = []): CasusBelli => ({ kind, targetSettlementIds: targets, claimantId: null });

interface Duel {
  k: Kit;
  war: War;
  a: Army;
  d: Army;
}

function duel(opts: { aMen?: number; dMen?: number; aQ?: number; dQ?: number; burn?: number } = {}): Duel {
  const k = setup();
  const w = k.world;
  for (let i = 0; i < (opts.burn ?? 0) * 7; i++) k.game.ctx.rng.next();
  const ra = makeRealm(w, 1, 'Avaria');
  const rd = makeRealm(w, 2, 'Zulhai');
  makeSettlement(w, ra, 11, 10, 10, { manpower: 0 });
  makeSettlement(w, rd, 21, 30, 30, { manpower: 0 });
  const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
  const a = k.mil.spawnArmy({ realmId: 1, x: 24, y: 24, soldiers: opts.aMen ?? 800, homeSettlementId: 11, warId: war.id, leaderId: null });
  const d = k.mil.spawnArmy({ realmId: 2, x: 25, y: 24, soldiers: opts.dMen ?? 800, homeSettlementId: 21, warId: war.id, leaderId: null });
  if (opts.aQ) a.quality = opts.aQ;
  if (opts.dQ) d.quality = opts.dQ;
  return { k, war, a, d };
}

function active(k: Kit): Battle | undefined {
  for (const b of k.world.battles.values()) if (b.endTick === null) return b;
  return undefined;
}

function runUntilOver(k: Kit, max = 40): Battle {
  let b: Battle | undefined;
  for (let i = 0; i < max; i++) {
    k.run(1);
    b = b ?? [...k.world.battles.values()][0];
    if (b && b.endTick !== null) return b;
  }
  throw new Error('battle never ended');
}

describe('tactical battle creation', () => {
  it('creates a battle when hostile armies meet, with regiments on land inside the field', () => {
    const { k, a, d } = duel();
    const started: number[] = [];
    k.game.ctx.events.on('battleStarted', (e) => started.push(e.battleId));
    k.run(1);
    const b = active(k)!;
    expect(b).toBeTruthy();
    expect(started).toEqual([b.id]);
    expect(b.kind).toBe('field');
    expect(b.name).toBe('Battle of Town21');
    expect(b.radius).toBeGreaterThanOrEqual(5);
    expect(b.radius).toBeLessThanOrEqual(8);
    expect(isLandAt(k.world, b.x, b.y)).toBe(true);
    expect(b.sides[0].armyIds.length + b.sides[1].armyIds.length).toBe(2);
    expect(b.sides[0].startMen).toBe(800);
    expect(b.sides[1].startMen).toBe(800);
    expect(a.state).toBe('fighting');
    expect(d.state).toBe('fighting');
    for (const s of [0, 1]) {
      const regs = b.regiments.filter((r) => r.side === s);
      expect(regs.length).toBeGreaterThanOrEqual(2);
      expect(regs.length).toBeLessThanOrEqual(14);
      expect(regs.reduce((n, r) => n + r.men, 0)).toBe(800);
    }
    for (const r of b.regiments) {
      expect(standable(k.world, b, r.x, r.y, 1.0)).toBe(true);
      expect(r.frontage).toBeGreaterThanOrEqual(0.5);
      expect(r.frontage).toBeLessThanOrEqual(2.2);
    }
    expect(battleAt(k.world, b.x, b.y)).toBe(b);
    expect(battleOfArmy(k.world, a.id)).toBe(b);
    // exactly one regiment per army carries... no leader here, so nobody
    expect(b.regiments.some((r) => r.hasGeneral)).toBe(false);
  });

  it('deploys on cramped coastal ground without leaving land', () => {
    const { k } = duel();
    // flood most of the south half of the field and put a lake next to the centre
    const w = k.world;
    for (let y = 25; y < 45; y++) for (let x = 3; x < 45; x++) w.biome[y * w.width + x] = 0;
    for (let y = 20; y < 24; y++) for (let x = 20; x < 27; x++) w.biome[y * w.width + x] = 2;
    k.run(1);
    const b = active(k)!;
    expect(b).toBeTruthy();
    for (const r of b.regiments) expect(standable(w, b, r.x, r.y, 1.0)).toBe(true);
    k.run(12);
    for (const r of b.regiments) if (r.state !== 'gone') expect(standable(w, b, r.x, r.y, 1.0)).toBe(true);
  });

  it('builds regiments from the culture: nomads field riders, early cultures skirmishers', () => {
    const k = setup();
    const w = k.world;
    w.cultures.set(1, { id: 1, era: 0, ethos: 'communal', traditions: [], innovations: [], extinctTick: null } as any);
    w.cultures.set(2, { id: 2, era: 3, ethos: 'nomadic', traditions: ['horse_lords'], innovations: ['horse_riding'], extinctTick: null } as any);
    const ra = makeRealm(w, 1, 'Avaria', { cultureId: 1 });
    const rd = makeRealm(w, 2, 'Zulhai', { cultureId: 2 });
    makeSettlement(w, ra, 11, 10, 10, { manpower: 0 });
    makeSettlement(w, rd, 21, 30, 30, { manpower: 0 });
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    k.mil.spawnArmy({ realmId: 1, x: 24, y: 24, soldiers: 1000, homeSettlementId: 11, warId: war.id });
    k.mil.spawnArmy({ realmId: 2, x: 25, y: 24, soldiers: 1000, homeSettlementId: 21, warId: war.id });
    k.run(1);
    const b = active(k)!;
    const share = (side: number, kinds: string[]) =>
      b.regiments.filter((r) => r.side === side && kinds.includes(r.kind)).reduce((n, r) => n + r.men, 0) / 1000;
    expect(share(0, ['cavalry', 'horse_archers', 'archers'])).toBe(0);
    expect(share(0, ['skirmishers'])).toBeGreaterThan(0.15);
    expect(share(1, ['cavalry', 'horse_archers'])).toBeGreaterThan(0.35);
    expect(b.regiments.find((r) => r.side === 1 && r.kind === 'horse_archers')!.name).toContain('Horse Archers');
  });

  it('gives a leader a guard regiment named for them and tiny warbands two regiments', () => {
    const k = setup();
    const w = k.world;
    const ra = makeRealm(w, 1, 'Avaria');
    const rd = makeRealm(w, 2, 'Zulhai');
    makeSettlement(w, ra, 11, 10, 10, { manpower: 0 });
    makeSettlement(w, rd, 21, 30, 30, { manpower: 0 });
    makeCharacter(w, 500, 1, 12);
    (k.game.ctx.api.characters as any).fullName = (id: number) => (id === 500 ? 'King Aldric' : 'x');
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    k.mil.spawnArmy({ realmId: 1, x: 24, y: 24, soldiers: 600, homeSettlementId: 11, warId: war.id, leaderId: 500 });
    k.mil.spawnArmy({ realmId: 2, x: 25, y: 24, soldiers: 30, homeSettlementId: 21, warId: war.id, leaderId: null });
    k.run(1);
    const b = active(k)!;
    const gen = b.regiments.filter((r) => r.side === 0 && r.hasGeneral);
    expect(gen).toHaveLength(1);
    expect(gen[0].kind).toBe('guard');
    expect(gen[0].name).toBe('Household Guard of King Aldric');
    expect(b.regiments.filter((r) => r.side === 1)).toHaveLength(2);
    expect(b.sides[0].leaderId).toBe(500);
  });
});

describe('tactical battle course', () => {
  it('runs to one decisive end with consistent books', () => {
    const { k, war, a, d } = duel({ aMen: 1000, dMen: 700 });
    const ended: any[] = [];
    const fought: any[] = [];
    k.game.ctx.events.on('battleEnded', (e) => ended.push(e));
    k.game.ctx.events.on('battleFought', (e) => fought.push(e));
    const homes = k.world.settlements.get(11)!.pop + k.world.settlements.get(21)!.pop;
    const b = runUntilOver(k);
    expect(b.phase).toBe('over');
    expect(b.winner === 0 || b.winner === 1).toBe(true);
    expect(b.endTick).toBe(k.world.tick);
    expect(b.step).toBeGreaterThan(BATTLE_STEPS_PER_DAY * 2);
    expect(b.step).toBeLessThanOrEqual(150);
    expect(ended).toHaveLength(1);
    expect(fought).toHaveLength(1);
    expect(ended[0].battleId).toBe(b.id);
    expect(ended[0].winnerRealmId).toBe(b.sides[b.winner!].realmId);
    expect(fought[0].warId).toBe(war.id);
    // one record, consistent with the sides
    expect(war.battles).toHaveLength(1);
    const rec = war.battles[0];
    expect(rec.attackerLosses).toBe(b.sides[0].losses);
    expect(rec.defenderLosses).toBe(b.sides[1].losses);
    expect(rec.name).toBe(b.name);
    // soldiers match survivors, deaths paid to homes exactly once
    for (const [army, side] of [[a, 0], [d, 1]] as const) {
      const survivors = b.regiments.filter((r) => r.side === side).reduce((n, r) => n + r.men, 0);
      const live = k.world.armies.get(army.id);
      if (live) expect(live.soldiers).toBe(survivors);
      else expect(survivors).toBe(0);
      expect(b.sides[side].losses).toBe(b.sides[side].startMen - survivors);
    }
    const paid = k.calls.popLoss.reduce((n, p) => n + p.n, 0);
    expect(paid).toBe(b.sides[0].losses + b.sides[1].losses);
    expect(war.attackerCasualties).toBe(b.sides[0].losses);
    expect(war.defenderCasualties).toBe(b.sides[1].losses);
    expect(k.world.settlements.get(11)!.pop + k.world.settlements.get(21)!.pop).toBe(homes - paid);
    // the loser falls back, nobody is left fighting
    const loser = b.winner === 0 ? k.world.armies.get(d.id) : k.world.armies.get(a.id);
    if (loser) expect(loser.state).toBe('retreating');
    for (const x of k.world.armies.values()) expect(x.state).not.toBe('fighting');
    // loser lost more men than the winner
    expect(b.sides[1 - b.winner!].losses).toBeGreaterThan(b.sides[b.winner!].losses);
    // it is deleted a few days later, with its private state
    expect(k.world.battles.has(b.id)).toBe(true);
    k.run(3);
    expect(k.world.battles.has(b.id)).toBe(true);
    k.run(2);
    expect(k.world.battles.has(b.id)).toBe(false);
    expect((k.world.ext.military.tac.battles as any)[b.id]).toBeUndefined();
  });

  it('shows the phases of a battle and keeps volleys short', () => {
    const { k } = duel({ aMen: 1200, dMen: 1200 });
    k.world.cultures.set(1, { id: 1, era: 3, ethos: 'warlike', traditions: [], innovations: ['horse_riding'], extinctTick: null } as any);
    const phases = new Set<string>();
    let maxVolleys = 0;
    let sawShooting = false;
    let sawRout = false;
    for (let i = 0; i < 40; i++) {
      k.run(1);
      const b = [...k.world.battles.values()][0];
      if (!b) continue;
      phases.add(b.phase);
      maxVolleys = Math.max(maxVolleys, b.volleys.length);
      for (const r of b.regiments) {
        if (r.state === 'shooting') sawShooting = true;
        if (r.state === 'routing') sawRout = true;
      }
      if (b.endTick !== null) break;
    }
    expect(phases.has('deploy') || phases.has('skirmish')).toBe(true);
    expect(phases.has('clash')).toBe(true);
    expect(phases.has('over')).toBe(true);
    expect(maxVolleys).toBeLessThanOrEqual(16);
    expect(sawShooting).toBe(true);
    expect(sawRout).toBe(true);
  });

  it('a much stronger army nearly always wins; even armies are not a foregone conclusion', () => {
    let strong = 0;
    let even = 0;
    const N = 16;
    for (let i = 0; i < N; i++) {
      const s = duel({ aMen: 1800, dMen: 800, burn: i });
      if (runUntilOver(s.k).winner === 0) strong++;
      const e = duel({ aMen: 1000, dMen: 1000, burn: i });
      if (runUntilOver(e.k).winner === 0) even++;
    }
    expect(strong).toBeGreaterThanOrEqual(N - 1);
    expect(even).toBeGreaterThanOrEqual(2);
    expect(even).toBeLessThanOrEqual(N - 2);
  });

  it('better troops can upset a larger army', () => {
    let wins = 0;
    const N = 16;
    for (let i = 0; i < N; i++) {
      const s = duel({ aMen: 700, dMen: 950, aQ: 1.7, dQ: 1.0, burn: i });
      if (runUntilOver(s.k).winner === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(3);
    expect(wins).toBeLessThanOrEqual(N - 1);
  });

  it('armies arriving later join their side and enter from where they came', () => {
    const { k, war } = duel();
    k.run(1);
    const b = active(k)!;
    const before = b.regiments.length;
    const reinf = k.mil.spawnArmy({ realmId: 1, x: Math.round(b.x - b.radius - 0.5), y: Math.round(b.y), soldiers: 300, homeSettlementId: 11, warId: war.id });
    k.run(1);
    expect(b.sides[0].armyIds).toContain(reinf.id);
    expect(reinf.state === 'fighting' || b.endTick !== null).toBe(true);
    expect(b.regiments.length).toBeGreaterThan(before);
    expect(b.sides[0].startMen).toBe(1100);
    const mine = b.regiments.filter((r) => r.armyId === reinf.id);
    expect(mine.length).toBeGreaterThanOrEqual(2);
    for (const r of mine) expect(standable(k.world, b, r.x, r.y, 1.0)).toBe(true);
  });
});

describe('tactical battle edge cases', () => {
  it('damageArmy on an army in a battle takes men from its regiments', () => {
    const { k, a } = duel();
    k.run(2);
    const b = active(k)!;
    const mine = () => b.regiments.filter((r) => r.armyId === a.id);
    const before = mine().reduce((n, r) => n + r.men, 0);
    const moraleBefore = mine().map((r) => r.morale);
    const dealt = k.mil.damageArmy(a.id, 200, 'lightning');
    expect(dealt).toBe(200);
    expect(mine().reduce((n, r) => n + r.men, 0)).toBe(before - 200);
    expect(a.soldiers).toBe(before - 200);
    expect(mine().some((r, i) => r.morale < moraleBefore[i] - 1)).toBe(true);
    // deaths are paid once, even when the battle later finishes
    const b2 = runUntilOver(k);
    const paid = k.calls.popLoss.reduce((n, p) => n + p.n, 0);
    expect(paid).toBe(b2.sides[0].losses + b2.sides[1].losses);
  });

  it('wiping out an army mid-battle destroys it and the other side wins', () => {
    const { k, a } = duel();
    k.run(2);
    const b = active(k)!;
    k.mil.damageArmy(a.id, 5000, 'meteor');
    expect(k.world.armies.has(a.id)).toBe(false);
    k.run(1);
    expect(b.endTick).not.toBeNull();
    expect(b.winner).toBe(1);
  });

  it('losing the general with his guard can cost the leader his life or health', () => {
    let killed = 0;
    let hurt = 0;
    for (let i = 0; i < 14; i++) {
      const { k, a } = duel({ burn: i });
      makeCharacter(k.world, 500, 1, 12);
      a.leaderId = 500;
      k.world.characters.get(500)!.armyId = a.id;
      k.run(2);
      const b = active(k)!;
      expect(b.regiments.some((r) => r.armyId === a.id && r.hasGeneral)).toBe(true);
      k.mil.damageArmy(a.id, 5000, 'meteor');
      killed += k.calls.kill.filter((c) => c.id === 500).length;
      hurt += k.calls.traits.filter((c) => c.id === 500 && c.trait === 'wounded').length;
      expect(b.regiments.filter((r) => r.armyId === a.id).every((r) => r.hasGeneral === false || r.men === 0)).toBe(true);
    }
    expect(killed).toBeGreaterThanOrEqual(2);
    expect(killed + hurt).toBeGreaterThanOrEqual(4);
    expect(killed).toBeLessThan(14);
  });

  it('peace in the middle of a battle ends it cleanly without a winner', () => {
    const { k, war, a, d } = duel();
    const ended: number[] = [];
    k.game.ctx.events.on('battleEnded', (e) => ended.push(e.battleId));
    k.run(3);
    const b = active(k)!;
    k.mil.endWar(war.id, 'white_peace');
    expect(b.phase).toBe('over');
    expect(b.winner).toBeNull();
    expect(b.endTick).toBe(k.world.tick);
    for (const x of [a, d]) {
      const live = k.world.armies.get(x.id);
      if (live) expect(live.state).not.toBe('fighting');
    }
    expect(ended).toHaveLength(0);
    expect(war.battles).toHaveLength(0);
    k.run(6);
    expect(k.world.battles.size).toBe(0);
    expect(Object.keys(k.world.ext.military.tac.battles)).toHaveLength(0);
  });

  it('a destroyed realm or a disbanded army does not leave an orphaned battle', () => {
    const { k, d } = duel();
    k.run(2);
    k.mil.disbandArmy(d.id);
    k.run(3);
    const b = [...k.world.battles.values()][0];
    expect(b.endTick).not.toBeNull();
    expect(b.winner).toBe(0);
    for (const x of k.world.armies.values()) expect(x.state).not.toBe('fighting');

    const t = duel();
    t.k.run(2);
    t.k.game.ctx.api.politics.destroyRealm(2, 'test');
    t.k.run(2);
    const b2 = [...t.k.world.battles.values()][0];
    expect(b2.endTick).not.toBeNull();
    for (const x of t.k.world.armies.values()) expect(x.state).not.toBe('fighting');
  });

  it('survives a save and load in the middle of a battle', () => {
    const { k, war } = duel({ aMen: 900, dMen: 900 });
    k.run(4);
    const b = active(k)!;
    const json = serializeWorld(k.world);
    const k2 = setup(deserializeWorld(json));
    const b2 = k2.world.battles.get(b.id)!;
    expect(b2).toBeTruthy();
    expect(b2.step).toBe(b.step);
    expect(b2.regiments.length).toBe(b.regiments.length);
    expect(b2.regiments[0].men).toBe(b.regiments[0].men);
    const fought: number[] = [];
    k2.game.ctx.events.on('battleFought', (e) => fought.push(e.warId ?? -1));
    const over = runUntilOver(k2);
    expect(over.winner === 0 || over.winner === 1).toBe(true);
    expect(fought).toEqual([war.id]);
    for (const x of k2.world.armies.values()) expect(x.state).not.toBe('fighting');
    k2.run(5);
    expect(k2.world.battles.size).toBe(0);
  });
});

describe('tactical resolution', () => {
  const mk = (kind: Regiment['kind'], x: number, y: number, facing: number, men = 200): Regiment => ({
    id: Math.floor(Math.random() * 1e9),
    armyId: 1,
    realmId: 1,
    side: 0,
    kind,
    name: 'r',
    men,
    startMen: men,
    morale: 70,
    fatigue: 0,
    x,
    y,
    facing,
    frontage: 1.4,
    state: 'melee',
    targetId: null,
    hasGeneral: false,
    kills: 0,
  });

  it('flank and rear attacks do clearly more damage and morale loss than frontal ones', () => {
    const k = setup();
    const b = { id: 1, x: 24, y: 24, radius: 6 } as Battle;
    const be = newBattleExtForTest();
    const tgt = mk('infantry', 24, 24, 0);
    tgt.side = 1;
    const front = mk('infantry', 25, 24, Math.PI); // east of a target facing east
    const flank = mk('infantry', 24, 25, -Math.PI / 2);
    const rear = mk('infantry', 23, 24, 0);
    expect(bearingClass(front, tgt)).toBe(0);
    expect(bearingClass(flank, tgt)).toBe(1);
    expect(bearingClass(rear, tgt)).toBe(2);
    const ea = { ...be.regs[0] };
    const base = { w: k.world, b, be, tgt, ea, et: ea, overlap: 1, split: 1 };
    const kf = meleeKills({ ...base, att: front, cls: 0 });
    const kl = meleeKills({ ...base, att: flank, cls: 1 });
    const kr = meleeKills({ ...base, att: rear, cls: 2 });
    expect(kl).toBeGreaterThan(kf * 1.4);
    expect(kr).toBeGreaterThan(kl * 1.25);
    expect(meleeMoraleHit(0)).toBe(0);
    expect(meleeMoraleHit(1)).toBeGreaterThan(0.5);
    expect(meleeMoraleHit(2)).toBeGreaterThan(meleeMoraleHit(1) * 1.8);
  });

  it('spearmen punish frontal cavalry; cavalry crush archers; forest blunts missiles', () => {
    const k = setup();
    const b = { id: 1, x: 24, y: 24, radius: 6 } as Battle;
    const be = newBattleExtForTest();
    const e = { ...be.regs[0] };
    const common = { w: k.world, b, be, ea: e, et: e, overlap: 1, split: 1 };
    const cav = mk('cavalry', 25, 24, Math.PI);
    const spear = mk('spearmen', 24, 24, 0);
    spear.side = 1;
    const archers = mk('archers', 24, 24, 0);
    archers.side = 1;
    const inf = mk('infantry', 24, 24, 0);
    inf.side = 1;
    const vsSpear = meleeKills({ ...common, att: cav, tgt: spear, cls: 0 });
    const vsInf = meleeKills({ ...common, att: cav, tgt: inf, cls: 0 });
    const vsArch = meleeKills({ ...common, att: cav, tgt: archers, cls: 0 });
    expect(vsSpear).toBeLessThan(vsInf * 0.7);
    expect(vsArch).toBeGreaterThan(vsInf * 1.5);
    const back = meleeKills({ ...common, att: spear, tgt: cav, cls: 0 });
    const plain = meleeKills({ ...common, att: mk('infantry', 24, 24, 0), tgt: cav, cls: 0 });
    expect(back).toBeGreaterThan(plain * 1.3);
    // missiles
    const shooter = mk('archers', 21, 24, 0);
    const target = mk('infantry', 24, 24, Math.PI);
    target.side = 1;
    const open = missileKills({ w: k.world, be, shooter, target, es: e, et: e, dist: 3 });
    k.world.flora[24 * k.world.width + 24] = 3;
    const wood = missileKills({ w: k.world, be, shooter, target, es: e, et: e, dist: 3 });
    expect(wood).toBeLessThan(open * 0.6);
    const far = missileKills({ w: k.world, be, shooter, target, es: e, et: e, dist: 3.9 });
    expect(far).toBeLessThan(open);
  });
});

describe('assaults', () => {
  function fort(garrison: number, fortLevel: number, attackers: number) {
    const k = setup();
    const w = k.world;
    const ra = makeRealm(w, 1, 'Avaria');
    const rd = makeRealm(w, 2, 'Zulhai');
    makeSettlement(w, ra, 11, 10, 10, { manpower: 0 });
    const s = makeSettlement(w, rd, 21, 24, 24, { manpower: 0, garrison, fortLevel });
    makeSettlement(w, rd, 22, 34, 34, { manpower: 0 });
    makeSettlement(w, rd, 23, 36, 30, { manpower: 0 });
    makeSettlement(w, rd, 24, 38, 38, { manpower: 0 });
    const war = k.mil.declareWar(1, 2, cb('conquest', [21]))!;
    const a = k.mil.spawnArmy({ realmId: 1, x: 22, y: 24, soldiers: attackers, homeSettlementId: 11, warId: war.id });
    a.state = 'sieging';
    a.targetSettlementId = 21;
    s.siegedBy = a.id;
    return { k, w, s, war, a };
  }

  it('a strong army storms a garrisoned fort and the settlement falls', () => {
    const { k, s, war, a } = fort(40, 1, 1500);
    a.siegeProgress = 99.9;
    const ended: number[] = [];
    k.game.ctx.events.on('battleEnded', (e) => ended.push(e.battleId));
    k.run(1);
    const b = [...k.world.battles.values()][0];
    expect(b).toBeTruthy();
    expect(b.kind).toBe('assault');
    expect(b.settlementId).toBe(21);
    expect(b.sides[1].startMen).toBe(40);
    expect(b.sides[0].armyIds).toEqual([a.id]);
    expect(a.state).toBe('fighting');
    // defenders sit tight around the settlement
    for (const r of b.regiments.filter((x) => x.side === 1)) expect(Math.hypot(r.x - s.x, r.y - s.y)).toBeLessThan(2.6);
    const g0 = s.garrison;
    const over = runUntilOver(k);
    expect(over.winner).toBe(0);
    expect(ended).toEqual([b.id]);
    expect(s.occupiedBy).toBe(1);
    expect(a.state).not.toBe('fighting');
    expect(s.garrison).toBeLessThan(g0);
    expect(war.defenderCasualties).toBeGreaterThan(0);
    expect(k.calls.popLoss.filter((p) => p.sid === 21).reduce((n, p) => n + p.n, 0)).toBe(over.sides[1].losses);
    expect(war.battles).toHaveLength(1);
    expect(war.battles[0].winner).toBe('attacker');
  });

  it('a small army breaks against strong walls and the siege is lifted', () => {
    let held = 0;
    const N = 10;
    for (let i = 0; i < N; i++) {
      const { k, s, war, a } = fort(110, 4, 120);
      for (let j = 0; j < i * 5; j++) k.game.ctx.rng.next();
      const m = createMil(k.game.ctx);
      buildHash(m);
      const group = [a];
      expect(startAssault(m, group, s, war, 'attacker')).toBeTruthy();
      const b = runUntilOver(k, 30);
      if (b.winner === 1) {
        held++;
        expect(s.occupiedBy).toBeNull();
        expect(s.siegedBy).toBeNull();
        const live = k.world.armies.get(a.id);
        if (live) expect(live.state).toBe('retreating');
        expect(war.battles[0].winner).toBe('defender');
        expect(s.garrison).toBeLessThanOrEqual(110);
      }
    }
    expect(held).toBeGreaterThanOrEqual(8);
  });

  it('garrisons under 15 men fall without an assault', () => {
    const { k, s, a } = fort(10, 1, 600);
    a.siegeProgress = 99.9;
    k.run(1);
    expect(k.world.battles.size).toBe(0);
    expect(s.occupiedBy).toBe(1);
  });
});

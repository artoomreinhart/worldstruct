// Turning armies (and garrisons) into regiments: composition from culture, names, stats.

import { techAgeOfEra, UNIT_NAMES } from '../../core/constants';
import type { Army, Battle, Culture, Id, Regiment, RegimentKind, Settlement } from '../../core/types';
import { clamp, isAlive } from '../../core/util';
import { adj, type Mil } from '../mil';
import { frontageFor } from './field';
import { KINDS, T } from './stats';
import { rext, type BattleExt } from './types';
import { unitStats } from './units';

export type Comp = Record<RegimentKind, number>;

const emptyComp = (): Comp => ({ infantry: 0, spearmen: 0, archers: 0, skirmishers: 0, cavalry: 0, horse_archers: 0, guard: 0 });

export const nth = (n: number): string => {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

/** Weights per later age, in the order infantry, spearmen, archers, skirmishers, cavalry, horse archers, guard. */
const LATER_COMP: number[][] = [
  [0.46, 0.12, 0.13, 0.1, 0.12, 0.03, 0.04], // Industrial
  [0.38, 0.17, 0.13, 0.08, 0.15, 0.05, 0.04], // Modern
  [0.36, 0.16, 0.13, 0.1, 0.14, 0.07, 0.04], // Information
  [0.35, 0.16, 0.13, 0.1, 0.14, 0.07, 0.05], // Fusion
  [0.34, 0.16, 0.13, 0.1, 0.14, 0.08, 0.05], // Stellar
];

/** From the Industrial age on, the army is a combined-arms force; culture only leans it. */
function laterComposition(age: number, culture: Culture | undefined, rebel: boolean): Comp {
  const c = emptyComp();
  if (rebel) {
    c.infantry = 0.62;
    c.spearmen = 0.18;
    c.skirmishers = 0.2;
    return c;
  }
  const row = LATER_COMP[age - 1];
  KINDS_BY_ROW.forEach((k, i) => (c[k] = row[i]));
  const trad = new Set(culture?.traditions ?? []);
  const ethos = culture?.ethos;
  if (ethos === 'nomadic' || trad.has('horse_lords')) {
    c.cavalry += 0.05;
    c.horse_archers += 0.05;
  }
  if (ethos === 'warlike' || trad.has('warrior_code')) {
    c.guard += 0.03;
    c.cavalry += 0.02;
  }
  if (ethos === 'courtly') c.guard += 0.03;
  if (ethos === 'scholarly') {
    c.archers += 0.03;
    c.skirmishers += 0.02;
  }
  if (ethos === 'mercantile') {
    c.archers += 0.02;
    c.horse_archers += 0.02;
  }
  if (ethos === 'seafaring') c.horse_archers += 0.03;
  if (trad.has('forest_folk')) {
    c.skirmishers += 0.07;
    c.cavalry *= 0.6;
  }
  if (trad.has('mountain_holds') || ethos === 'stoic') c.spearmen += 0.05;
  let rest = 0;
  for (const k of KINDS) if (k !== 'infantry') rest += c[k];
  c.infantry = Math.max(0.15, 1 - rest);
  return norm(c);
}

const KINDS_BY_ROW: RegimentKind[] = ['infantry', 'spearmen', 'archers', 'skirmishers', 'cavalry', 'horse_archers', 'guard'];

/** Unit-type weights an army fields, from its culture's era, ethos, traditions and innovations. */
export function composition(culture: Culture | undefined, rebel: boolean): Comp {
  const age = techAgeOfEra(culture?.era ?? 0);
  if (age > 0) return laterComposition(age, culture, rebel);
  const c = emptyComp();
  const era = culture ? culture.era : 2;
  const inn = new Set(culture?.innovations ?? []);
  const trad = new Set(culture?.traditions ?? []);
  const ethos = culture?.ethos;
  if (rebel) {
    c.infantry = 0.34;
    c.spearmen = 0.26;
    c.skirmishers = 0.3;
    c.archers = era >= 1 ? 0.1 : 0;
    return norm(c);
  }
  const skirm = [0.36, 0.22, 0.15, 0.1, 0.08, 0.06][clamp(Math.floor(era), 0, 5)];
  const spear = [0.42, 0.42, 0.32, 0.28, 0.22, 0.16][clamp(Math.floor(era), 0, 5)];
  c.skirmishers = skirm;
  c.spearmen = spear;
  c.archers = [0, 0.1, 0.16, 0.18, 0.2, 0.18][clamp(Math.floor(era), 0, 5)];
  let guard = era >= 2 ? 0.05 : era >= 1 ? 0.02 : 0;
  const riders = inn.has('horse_riding') || trad.has('horse_lords') || ethos === 'nomadic';
  const canRide = riders && (era >= 1 || inn.has('animal_husbandry'));
  if (inn.has('horse_riding')) c.cavalry += 0.1;
  if (inn.has('stirrups')) c.cavalry += 0.08;
  if (era >= 4 && c.cavalry > 0) c.cavalry += 0.02;
  if (ethos === 'nomadic' && canRide) {
    c.cavalry += 0.24;
    c.horse_archers += 0.2;
    c.spearmen -= 0.16;
    c.skirmishers -= 0.05;
  }
  if (trad.has('horse_lords') && canRide) {
    c.cavalry += 0.12;
    c.horse_archers += 0.08;
  }
  if (ethos === 'seafaring') {
    c.skirmishers += 0.1;
    c.archers += era >= 1 ? 0.05 : 0;
  }
  if (trad.has('forest_folk')) {
    c.skirmishers += 0.1;
    c.archers += era >= 1 ? 0.08 : 0;
    c.cavalry *= 0.4;
  }
  if (ethos === 'warlike' || trad.has('warrior_code')) {
    guard += era >= 1 ? 0.05 : 0.02;
    c.spearmen -= 0.04;
  }
  if (ethos === 'courtly') guard += 0.04;
  if (inn.has('standing_armies')) guard += 0.04;
  if (trad.has('mountain_holds') || ethos === 'stoic') c.spearmen += 0.06;
  if ((ethos === 'mercantile' || ethos === 'scholarly') && era >= 1) c.archers += 0.04;
  if (inn.has('military_drill')) {
    c.spearmen -= 0.04;
    c.skirmishers -= 0.04;
  }
  c.guard = guard;
  let rest = 0;
  for (const k of KINDS) {
    c[k] = Math.max(0, c[k]);
    if (k !== 'infantry') rest += c[k];
  }
  c.infantry = Math.max(0.12, 1 - rest);
  if (ethos === 'warlike') c.infantry += 0.06;
  return norm(c);
}

function norm(c: Comp): Comp {
  let s = 0;
  for (const k of KINDS) s += c[k];
  if (s <= 0) {
    c.infantry = 1;
    return c;
  }
  for (const k of KINDS) c[k] /= s;
  return c;
}

/** Split `n` regiments over the kinds by weight (largest remainder, random tie-break). */
function allocate(w: Comp, n: number, m: Mil): Record<RegimentKind, number> {
  const out = emptyComp();
  const rem: { k: RegimentKind; f: number }[] = [];
  let used = 0;
  for (const k of KINDS) {
    const x = w[k] * n;
    out[k] = Math.floor(x);
    used += out[k];
    rem.push({ k, f: x - out[k] + m.ctx.rng.next() * 0.05 });
  }
  rem.sort((a, b) => b.f - a.f);
  for (let i = 0; used < n && i < rem.length; i++, used++) out[rem[i].k]++;
  // a kind that makes up a real share of the army should show up at all
  if (n >= 4) {
    for (const k of KINDS) {
      if (out[k] === 0 && w[k] >= 0.11) {
        const big = KINDS.reduce((a, b) => (out[b] > out[a] ? b : a), 'infantry' as RegimentKind);
        if (out[big] > 1) {
          out[big]--;
          out[k]++;
        }
      }
    }
  }
  return out;
}

function leaderName(m: Mil, id: Id): string {
  try {
    const n = m.ctx.api.characters.fullName(id);
    if (typeof n === 'string' && n) return n;
  } catch {
    /* fall through */
  }
  return m.world.characters.get(id)?.name ?? 'the commander';
}

function kindName(kind: RegimentKind, era: number, rebel: boolean): string {
  switch (kind) {
    case 'infantry':
      return rebel ? 'Levy' : era <= 0 ? 'Warband' : era >= 4 ? 'Men-at-Arms' : 'Swords';
    case 'spearmen':
      return era <= 0 ? 'Spears' : era >= 4 ? 'Pikes' : 'Spears';
    case 'archers':
      return era >= 4 ? 'Bowmen' : 'Archers';
    case 'skirmishers':
      return era <= 1 ? 'Slingers' : 'Skirmishers';
    case 'cavalry':
      return era >= 4 ? 'Lancers' : era >= 2 ? 'Horse' : 'Riders';
    case 'horse_archers':
      return 'Horse Archers';
    case 'guard':
      return 'Guard';
  }
}

function newRegiment(m: Mil, army: Army | null, realmId: Id, side: 0 | 1, kind: RegimentKind, men: number, name: string, age: number): Regiment {
  return {
    age,
    id: m.ctx.newId(),
    armyId: army ? army.id : -1,
    realmId,
    side,
    kind,
    name,
    men,
    startMen: men,
    morale: 70,
    fatigue: 0,
    x: 0,
    y: 0,
    facing: 0,
    frontage: frontageFor(kind, men, age),
    state: 'deploying',
    targetId: null,
    hasGeneral: false,
    kills: 0,
  };
}

function roleFor(kind: RegimentKind): 'front' | 'screen' | 'missile' | 'wing' | 'kite' {
  switch (kind) {
    case 'archers':
      return 'missile';
    case 'skirmishers':
      return 'screen';
    case 'cavalry':
      return 'wing';
    case 'horse_archers':
      return 'kite';
    default:
      return 'front';
  }
}

function martialOf(m: Mil, army: Army): number {
  if (army.leaderId === null) return 8;
  const c = m.world.characters.get(army.leaderId);
  return isAlive(c) ? c.skills.martial : 8;
}

/** Split an army into regiments (appended to battle.regiments). Returns them. */
export function regimentsFromArmy(m: Mil, battle: Battle, be: BattleExt, army: Army, side: 0 | 1, maxRegs: number): Regiment[] {
  const { world, ctx } = m;
  const realm = world.realms.get(army.realmId);
  const culture = realm ? world.cultures.get(realm.cultureId) : undefined;
  const comp = composition(culture, army.isRebel);
  const soldiers = Math.max(1, army.soldiers);
  const per = clamp(soldiers / 8, 15, 400);
  let n = clamp(Math.round(soldiers / per), 2, 14);
  if (soldiers < 40) n = 2;
  n = Math.max(1, Math.min(n, maxRegs, soldiers));
  const counts = allocate(comp, n, m);
  const leader = army.leaderId !== null ? world.characters.get(army.leaderId) : undefined;
  const hasLeader = isAlive(leader);
  const age = techAgeOfEra(culture?.era ?? 0);
  const steppe = age === 0 && comp.cavalry + comp.horse_archers >= 0.38;
  if (hasLeader && !steppe && counts.guard === 0 && n >= 2) {
    // the general needs a household guard: convert one line regiment
    const from: RegimentKind = counts.infantry > 0 ? 'infantry' : counts.spearmen > 0 ? 'spearmen' : (KINDS.find((k) => counts[k] > 0) ?? 'infantry');
    counts[from]--;
    counts.guard++;
  }
  // sizes
  const kinds: RegimentKind[] = [];
  for (const k of KINDS) for (let i = 0; i < counts[k]; i++) kinds.push(k);
  if (kinds.length === 0) kinds.push('infantry');
  const raw = kinds.map((k) => unitStats(k, age).size * ctx.rng.range(0.82, 1.18));
  const tot = raw.reduce((a, b) => a + b, 0);
  const men = raw.map((r) => Math.max(1, Math.round((r / tot) * soldiers)));
  let diff = soldiers - men.reduce((a, b) => a + b, 0);
  let bi = 0;
  for (let i = 1; i < men.length; i++) if (men[i] > men[bi]) bi = i;
  men[bi] = Math.max(1, men[bi] + diff);
  diff = soldiers - men.reduce((a, b) => a + b, 0);
  if (diff !== 0) men[bi] = Math.max(1, men[bi] + diff);

  const adjective = adj(realm?.name ?? 'Nameless');
  const era = culture?.era ?? 2;
  const perKind: Record<string, number> = {};
  const seen: Record<string, number> = {};
  for (const k of kinds) perKind[k] = (perKind[k] ?? 0) + 1;
  const out: Regiment[] = [];
  const baseMorale = clamp(army.morale, 20, 100);
  const bonus = hasLeader ? (martialOf(m, army) - 8) * 0.4 : 0;
  // general rides with the guard, or with the biggest cavalry body for steppe peoples
  let generalIdx = -1;
  if (hasLeader) {
    const want: RegimentKind = steppe ? 'cavalry' : 'guard';
    let best = -1;
    for (let i = 0; i < kinds.length; i++) if (kinds[i] === want && (best < 0 || men[i] > men[best])) best = i;
    if (best < 0) for (let i = 0; i < kinds.length; i++) if (kinds[i] === 'guard' && (best < 0 || men[i] > men[best])) best = i;
    if (best < 0) for (let i = 0; i < kinds.length; i++) if (best < 0 || men[i] > men[best]) best = i;
    generalIdx = best;
  }
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    seen[kind] = (seen[kind] ?? 0) + 1;
    let name: string;
    if (i === generalIdx && kind === 'guard' && hasLeader) name = `${age > 0 ? UNIT_NAMES.guard[age] : 'Household Guard'} of ${leaderName(m, leader!.id)}`;
    else {
      const unit = age > 0 ? UNIT_NAMES[kind][age] : kind === 'guard' ? 'Guard' : kindName(kind, era, army.isRebel);
      const label = `${adjective} ${unit}`;
      name = perKind[kind] > 1 ? `${nth(seen[kind])} ${label}` : label;
    }
    const r = newRegiment(m, army, army.realmId, side, kind, men[i], name, age);
    const stats = unitStats(kind, age);
    r.morale = clamp(baseMorale * stats.morale + bonus + ctx.rng.range(-6, 6), 25, 100);
    r.hasGeneral = i === generalIdx;
    const e = rext(be, r);
    e.role = roleFor(kind);
    e.ammo = stats.ammo;
    e.q = clamp(army.quality * (kind === 'guard' ? 1.1 : 1) * ctx.rng.range(0.95, 1.05), 0.4, 3);
    e.f0 = r.frontage;
    out.push(r);
    battle.regiments.push(r);
  }
  return out;
}

/** Garrison regiments for an assault: spearmen and archers sized from the garrison. */
export function regimentsFromGarrison(m: Mil, battle: Battle, be: BattleExt, s: Settlement, realmId: Id, men: number, side: 0 | 1, quality: number, fort: number): Regiment[] {
  const { ctx } = m;
  const per = clamp(men / 4, 14, 120);
  const n = clamp(Math.round(men / per), 2, 6);
  const nArchers = Math.max(1, Math.round(n * 0.4));
  const realm = m.world.realms.get(realmId);
  const culture = realm ? m.world.cultures.get(realm.cultureId) : undefined;
  const era = culture?.era ?? 2;
  const age = techAgeOfEra(culture?.era ?? 0);
  const adjective = adj(realm?.name ?? s.name);
  const out: Regiment[] = [];
  const seen: Record<string, number> = {};
  let left = men;
  for (let i = 0; i < n; i++) {
    // later garrisons man the works with riflemen and anti-armour crews, with guns behind them
    const wallKind: RegimentKind = age > 0 && (i - nArchers) % 2 === 0 ? 'infantry' : 'spearmen';
    const kind: RegimentKind = i < nArchers && era >= 1 ? 'archers' : i < nArchers ? 'skirmishers' : wallKind;
    const share = i === n - 1 ? left : Math.min(left - (n - 1 - i), Math.round(men / n * ctx.rng.range(0.85, 1.15)));
    const cnt = Math.max(1, share);
    left -= cnt;
    seen[kind] = (seen[kind] ?? 0) + 1;
    const label = age > 0 ? UNIT_NAMES[kind][age] : kind === 'spearmen' ? 'Garrison' : kind === 'archers' ? 'Wall Archers' : 'Slingers';
    const name = `${nth(seen[kind])} ${adjective} ${label} of ${s.name}`;
    const r = newRegiment(m, null, realmId, side, kind, cnt, name, age);
    r.morale = clamp(78 + fort * 4, 30, 100);
    const e = rext(be, r);
    e.role = kind === 'spearmen' || kind === 'infantry' ? 'front' : 'missile';
    e.ammo = unitStats(kind, age).ammo + 4;
    e.q = clamp(quality, 0.5, 2.4);
    e.wall = true;
    e.f0 = r.frontage;
    out.push(r);
    battle.regiments.push(r);
  }
  return out;
}

export const MAX_REGS = T.MAX_REGIMENTS;

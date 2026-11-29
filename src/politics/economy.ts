// Monthly realm upkeep: treasury, legitimacy, stability, rank, identity; yearly government evolution.

import { isCoastal } from '../core/grid';
import { addMod, clamp, modSum, pruneMods, realmSettlements, shareOf, years, isAlive } from '../core/util';
import type { CultureValues, Government, Id, Realm, Settlement } from '../core/types';
import {
  atWar,
  cultureMod,
  initExt,
  liveRealms,
  modernityOf,
  personalityOf,
  realmOf,
  TUNE,
  warsOf,
  chron,
  type PCtx,
} from './base';
import { lawsFor, realmFullName } from './info';
import { defaultSuccession, ensureCapital, ensureName, ensureRuler } from './realms';
import { onRulerDied } from './succession';
import { overextension } from './strain';

const GOV_TAX: Record<Government, number> = {
  tribal: 0.6,
  chiefdom: 0.7,
  nomadic: 0.6,
  feudal: 0.75,
  despotic: 0.95,
  republic: 0.8,
  merchant_republic: 0.9,
  theocracy: 0.85,
};

const GOV_STAB: Record<Government, number> = {
  tribal: 4,
  chiefdom: 3,
  nomadic: 2,
  feudal: 0,
  despotic: 6,
  republic: 0,
  merchant_republic: 1,
  theocracy: 4,
};

export const taxRate = (p: PCtx, r: Realm): number =>
  clamp(GOV_TAX[r.government] * (1 + cultureMod(p, r.cultureId, 'taxIncome') + modSum(r.mods, 'taxIncome', p.world.tick)), 0.2, 1.4);

/** Share of a direct vassal's gross income that goes to its liege, by the liege's centralisation. */
export const vassalShare = (liege: Realm): number => 0.1 + 0.08 * liege.centralization;

export function rankForSize(settlements: number, pop: number, slack = 1): number {
  let rank = 0;
  for (let i = 0; i < 4; i++) {
    if (settlements >= TUNE.rankSettlements[i] * slack || pop >= TUNE.rankPop[i] * slack) rank = i + 1;
  }
  return rank;
}

function grossTax(p: PCtx, r: Realm): number {
  let g = 0;
  for (const sid of r.settlementIds) {
    const s = p.world.settlements.get(sid);
    if (!s) continue;
    if (s.occupiedBy !== null && s.occupiedBy !== r.id) continue;
    g += s.taxIncome;
  }
  return g * taxRate(p, r);
}

export function monthlyUpkeep(p: PCtx): void {
  const { world } = p;
  const realms = liveRealms(p);

  const armyCost = new Map<Id, number>();
  for (const a of world.armies.values()) armyCost.set(a.realmId, (armyCost.get(a.realmId) ?? 0) + a.soldiers * 0.03);

  const gross = new Map<Id, number>();
  const net = new Map<Id, number>();
  for (const r of realms) {
    const g = grossTax(p, r);
    gross.set(r.id, g);
    net.set(r.id, g - (armyCost.get(r.id) ?? 0));
  }
  for (const r of realms) {
    const g = gross.get(r.id) ?? 0;
    const liege = realmOf(p, r.liegeId);
    if (liege) {
      const pay = g * vassalShare(liege);
      net.set(r.id, (net.get(r.id) ?? 0) - pay);
      net.set(liege.id, (net.get(liege.id) ?? 0) + pay);
    }
    for (const k in r.relations) {
      if (!r.relations[k].paysTributeTo) continue;
      const o = realmOf(p, +k);
      if (!o) continue;
      const pay = g * 0.12;
      net.set(r.id, (net.get(r.id) ?? 0) - pay);
      net.set(o.id, (net.get(o.id) ?? 0) + pay);
    }
  }

  for (const r of realms) {
    initExt(r, world.tick);
    const n = net.get(r.id) ?? 0;
    r.income = n;
    r.treasury = Math.max(-500, r.treasury + n);
    upkeepRealm(p, r);
  }
}

function upkeepRealm(p: PCtx, r: Realm): void {
  const { world } = p;
  pruneMods(r.mods, world.tick);

  // ruler safety net
  if (r.rulerId !== null) {
    const rc = world.characters.get(r.rulerId);
    if (rc && rc.deathTick !== null) onRulerDied(p, rc.id);
    else if (!rc) {
      r.rulerId = null;
    }
  }
  if (r.destroyedTick !== null) return;
  ensureRuler(p, r);
  ensureCapital(p, r);
  if (!r.name && r.settlementIds.length) ensureName(p, r, world.settlements.get(r.capitalId)?.name);

  // identity follows the ruler
  const ruler = r.rulerId !== null ? world.characters.get(r.rulerId) : undefined;
  if (ruler && isAlive(ruler)) {
    if (world.cultures.has(ruler.cultureId)) r.cultureId = ruler.cultureId;
    if (world.religions.has(ruler.religionId)) r.religionId = ruler.religionId;
  }
  // prune dangling claims and dead factions
  if (r.claims.length) r.claims = r.claims.filter((c) => world.settlements.has(c));

  // war exhaustion
  const wars = warsOf(p, r.id);
  if (wars.length > 0) r.ext.exhaust = Math.min(30, r.ext.exhaust + 1.5);
  else r.ext.exhaust = r.ext.exhaust * 0.9;

  updateRank(p, r);
  maybeCrisis(p, r);
  updateLegitimacy(p, r);
  updateStability(p, r);

  // lavish a swollen treasury on the court
  const cap = 150 + 100 * r.rank;
  if (r.treasury > cap) {
    const spend = (r.treasury - cap) * 0.05;
    r.treasury -= spend;
    // later economies are vastly richer; glory does not grow with them
    r.prestige += spend / (10 * (1 + 2 * modernityOf(p, r.cultureId)));
  }
  r.ext.warLegit = (r.ext.warLegit ?? 0) * 0.97;
}

const CRISES = [
  ['Court intrigue', 'plots and poisoned cups'],
  ['Hard years', 'failed harvests and mounting grievances'],
  ['A succession of scandals', 'scandal and mistrust'],
  ['Noble factions', 'feuding noble houses'],
  ['The treasury is plundered', 'corruption and embezzlement'],
];

/** Stochastic domestic crisis: a few years of lower stability and legitimacy. */
function maybeCrisis(p: PCtx, r: Realm): void {
  if (r.landless || r.ext.rebel || r.settlementIds.length < 2) return;
  const tick = p.world.tick;
  if ((r.ext.crisisUntil ?? 0) > tick) return;
  const chance = TUNE.crisisChance + Math.max(0, 55 - r.stability) * 0.00012 + overextension(p, r) * 0.00006;
  if (!p.rng.chance(chance)) return;
  const [head, cause] = p.rng.pick(CRISES);
  const dur = years(p.rng.range(3, 6));
  r.ext.crisisUntil = tick + dur;
  addMod(r.mods, { id: 'crisis', label: head, untilTick: tick + dur, effects: { stability: -14, legitimacy: -6 } });
  chron(p, 'politics', r.rank >= 3 ? 2 : 1, `${head} grips the ${realmFullName(r)}: ${cause} sap the crown's hold.`, [{ type: 'realm', id: r.id }]);
}

function updateRank(p: PCtx, r: Realm): void {
  if (r.landless || r.ext.rebel) return;
  const sets = realmSettlements(p.world, r.id, true);
  let pop = 0;
  for (const s of sets) pop += s.pop;
  // in the crowded later ages it takes far more people to count as a great power
  const crowd = 1 + 0.4 * modernityOf(p, r.cultureId);
  let up = rankForSize(sets.length, pop / crowd, 1);
  const down = rankForSize(sets.length, pop / crowd, 0.8);
  const liege = realmOf(p, r.liegeId);
  if (liege) up = Math.min(up, Math.max(liege.rank, 0));
  if (up > r.rank) {
    const old = r.rank;
    r.rank = up;
    if (old < 3 && up >= 3) {
      const cp = p.world.settlements.get(r.capitalId);
      chron(
        p,
        'politics',
        up >= 4 ? 3 : 2,
        up >= 4 ? `The ${realmFullName(r)} rises to imperial grandeur.` : `The ${realmFullName(r)} is proclaimed a kingdom.`,
        [{ type: 'realm', id: r.id }],
        cp ? { x: cp.x, y: cp.y } : undefined,
      );
    } else if (old < 4 && up >= 4) {
      chron(p, 'politics', 3, `The ${realmFullName(r)} rises to imperial grandeur.`, [{ type: 'realm', id: r.id }]);
    }
  } else if (down < r.rank) {
    r.rank = Math.max(down, r.rank - 1);
  }
}

function updateLegitimacy(p: PCtx, r: Realm): void {
  const { world } = p;
  const ruler = r.rulerId !== null ? world.characters.get(r.rulerId) : undefined;
  const law = r.succession;
  const lawBonus = law === 'strongest' ? 0 : law === 'elective' || law === 'tanistry' ? 10 : law === 'theocratic' ? 12 : law === 'open' ? 12 : 15;
  let target = 50 + lawBonus;
  target += clamp(r.prestige / 20, -8, 8);
  if (ruler) {
    target += clamp(ruler.prestige / 50, -6, 6);
    target += clamp((ruler.skills.diplomacy + ruler.skills.stewardship - 10) / 2, -5, 5);
  }
  const yrs = (world.tick - (r.ext.enthroned ?? world.tick)) / years(1);
  target += Math.min(10, yrs * 0.5);
  target += r.ext.warLegit ?? 0;
  target += modSum(r.mods, 'legitimacy', world.tick);
  target -= overextension(p, r) * 0.3;
  r.legitimacy = clamp(r.legitimacy + clamp((target - r.legitimacy) * 0.08, -2.5, 2.5), 0, 100);
}

function updateStability(p: PCtx, r: Realm): void {
  const { world } = p;
  const ruler = r.rulerId !== null ? world.characters.get(r.rulerId) : undefined;
  let pop = 0;
  let unrest = 0;
  let cult = 0;
  let faith = 0;
  for (const sid of r.settlementIds) {
    const s: Settlement | undefined = world.settlements.get(sid);
    if (!s) continue;
    pop += s.pop;
    unrest += s.unrest * s.pop;
    cult += (1 - shareOf(s.cultures, r.cultureId)) * s.pop;
    faith += (1 - shareOf(s.religions, r.religionId)) * s.pop;
  }
  const avgUnrest = pop > 0 ? unrest / pop : 0;
  const disunity = pop > 0 ? (cult + faith) / (2 * pop) : 0;
  const tolPenalty = r.tolerance >= 2 ? 8 : r.tolerance === 1 ? 14 : 20;
  const debt = r.treasury < 0 ? Math.min(20, -r.treasury / 15) : 0;
  const target =
    35 +
    r.legitimacy * 0.35 -
    avgUnrest * 0.25 -
    debt -
    r.ext.exhaust * 0.6 -
    disunity * tolPenalty -
    r.centralization * 1.5 +
    GOV_STAB[r.government] -
    overextension(p, r) -
    (ruler && ruler.skills.stewardship < 5 ? 3 : 0) +
    modSum(r.mods, 'stability', world.tick);
  r.stability = clamp(r.stability + clamp((target - r.stability) * 0.08, -3, 3), 0, 100);
  if (r.stability < TUNE.collapseStab) r.ext.lowStab = (r.ext.lowStab ?? 0) + 1;
  else r.ext.lowStab = Math.max(0, (r.ext.lowStab ?? 0) - 2);
}

// ---------------------------------------------------------------------------------------------
// Yearly: government evolution, laws, centralisation
// ---------------------------------------------------------------------------------------------

export function yearlyRealms(p: PCtx): void {
  for (const r of liveRealms(p)) {
    if (r.ext.rebel) continue;
    evolveGovernment(p, r);
    shiftLaws(p, r);
  }
}

function setGovernment(p: PCtx, r: Realm, next: Government): void {
  const before = realmFullName(r);
  r.government = next;
  if (!lawsFor(next).includes(r.succession)) {
    r.succession = defaultSuccession(p, next, p.world.cultures.get(r.cultureId));
  }
  if (next === 'despotic') r.centralization = Math.max(r.centralization, 3);
  else if (next === 'feudal') r.centralization = Math.min(Math.max(r.centralization, 1), 2);
  else if (next === 'republic' || next === 'merchant_republic') r.centralization = Math.min(r.centralization, 2);
  const after = realmFullName(r);
  const small = next === 'chiefdom';
  chron(
    p,
    'politics',
    small || before === after || r.rank < 2 ? 1 : 2,
    before === after ? `The ${before} reforms its government.` : `The ${before} reorganises as the ${after}.`,
    [{ type: 'realm', id: r.id }],
  );
}

function evolveGovernment(p: PCtx, r: Realm): void {
  const culture = p.world.cultures.get(r.cultureId);
  const era = culture?.era ?? 0;
  const v = culture?.values;
  const gov = r.government;
  if (era >= MODERN_STATE_ERA && v && modernReform(p, r, era, v)) return;
  if (gov === 'tribal') {
    if (r.rank >= 1 && p.rng.chance(0.5)) setGovernment(p, r, 'chiefdom');
    return;
  }
  if (gov === 'nomadic') {
    if (culture && culture.ethos !== 'nomadic' && r.rank >= 1 && p.rng.chance(0.3)) setGovernment(p, r, 'chiefdom');
    return;
  }
  if (gov === 'chiefdom') {
    if (r.rank < 2 || era < 1 || !p.rng.chance(0.35)) return;
    const cap = p.world.settlements.get(r.capitalId);
    const coastal = cap ? isCoastal(p.world, cap.x, cap.y) : false;
    const faith = p.world.religions.get(r.religionId);
    const choices: Government[] = ['feudal'];
    const weights = [1.5];
    if (v) {
      if (v.hierarchy < -0.25) {
        choices.push('republic');
        weights.push(1.5 + Math.max(0, v.collectivism));
      }
      if (v.mercantilism > 0.3 && coastal && v.hierarchy < 0.3) {
        choices.push('merchant_republic');
        weights.push(2);
      }
      if (v.piety > 0.4 && faith && (faith.doctrines.headOfFaith === 'temporal' || faith.doctrines.clergy === 'theocratic')) {
        choices.push('theocracy');
        weights.push(2.5);
      }
      if (v.hierarchy > 0.35) {
        choices.push('despotic');
        weights.push(1.5 + v.hierarchy);
      }
    }
    const pick = p.rng.weighted(choices, weights) ?? 'feudal';
    setGovernment(p, r, pick);
    return;
  }
  if (gov === 'feudal' && r.rank >= 4 && era >= 4 && v && v.hierarchy > 0.2 && p.rng.chance(0.05)) {
    setGovernment(p, r, 'despotic');
  }
}

/** From the Industrial Age old orders give way: clans become states and crowns face reformers. */
const MODERN_STATE_ERA = 6;

/** The government a modern people with these values builds. */
function modernForm(p: PCtx, r: Realm, v: CultureValues, hierarchy: number): Government | null {
  if (hierarchy < 0.05) {
    const cap = p.world.settlements.get(r.capitalId);
    return v.mercantilism > 0.35 && cap && isCoastal(p.world, cap.x, cap.y) ? 'merchant_republic' : 'republic';
  }
  return hierarchy > 0.4 ? 'despotic' : null;
}

/** Yearly chance of a modern reform. Returns true when the government changed. */
function modernReform(p: PCtx, r: Realm, era: number, v: CultureValues): boolean {
  const gov = r.government;
  const age = era - MODERN_STATE_ERA + 1;
  let next: Government | null = null;
  if (gov === 'tribal' || gov === 'chiefdom' || gov === 'nomadic') {
    if (p.rng.chance(0.12)) next = modernForm(p, r, v, v.hierarchy) ?? 'feudal';
  } else if (gov === 'feudal') {
    if (p.rng.chance(0.012 * age)) next = modernForm(p, r, v, v.hierarchy);
  } else if (gov === 'despotic') {
    if (era >= 7 && v.hierarchy < -0.1 && p.rng.chance(0.008 * age)) next = 'republic';
  } else if (gov === 'theocracy') {
    if (era >= 7 && v.piety < 0 && p.rng.chance(0.02)) next = 'republic';
  }
  if (!next || next === gov) return false;
  setGovernment(p, r, next);
  return true;
}

function shiftLaws(p: PCtx, r: Realm): void {
  const culture = p.world.cultures.get(r.cultureId);
  const era = culture?.era ?? 0;
  const ruler = realmOf(p, r.id) && r.rulerId !== null ? p.world.characters.get(r.rulerId) : undefined;
  const pers = personalityOf(p, ruler?.id);
  const rng = p.rng;
  if (r.government === 'feudal' && r.succession === 'partition' && era >= 3 && rng.chance(0.15)) {
    r.succession = 'primogeniture';
    chron(p, 'politics', 1, `The ${realmFullName(r)} abandons the custom of partible inheritance.`, [{ type: 'realm', id: r.id }]);
  } else if (!lawsFor(r.government).includes(r.succession)) {
    r.succession = defaultSuccession(p, r.government, culture);
  }
  if (culture && culture.genderLaw !== r.genderLaw && rng.chance(0.03)) r.genderLaw = culture.genderLaw;
  if (rng.chance(0.06)) {
    if (pers.ambition > 0.3 && r.rank >= 2) r.centralization = Math.min(4, r.centralization + 1);
    else if (pers.compassion > 0.4 || pers.ambition < -0.3) r.centralization = Math.max(0, r.centralization - 1);
  }
  if (rng.chance(0.06)) {
    if (pers.zeal > 0.4) r.tolerance = Math.max(0, r.tolerance - 1);
    else if (pers.compassion > 0.4 || pers.rationality > 0.4) r.tolerance = Math.min(2, r.tolerance + 1);
  }
}


// Strategic ruler AI: neighbour graph, diplomacy, claims, war decisions, peaceful vassalisation.

import { dist, isCoastal } from '../core/grid';
import { clamp, isAlive, realmTree, topLiege, years } from '../core/util';
import type { CasusBelliKind, Id, Personality, Realm, Settlement } from '../core/types';
import {
  acceptance,
  atWar,
  charOf,
  chron,
  cultureMod,
  hostility,
  num,
  personalityOf,
  realmOf,
  strengthOf,
  TUNE,
  warsOf,
  type PCtx,
} from './base';
import { addClaim, addOpinion, alliesOf, opinion, relation, setAlliance } from './diplomacy';
import { realmFullName } from './info';
import { destroyRealmInternal, setLiege } from './realms';

// ---------------------------------------------------------------------------------------------
// Neighbour graph
// ---------------------------------------------------------------------------------------------

export function neighbourMap(p: PCtx): Map<Id, Id[]> {
  const c = p.cache;
  const tick = p.world.tick;
  const stale = tick - c.nbrTick >= 360 || (c.nbrDirty && tick - c.nbrTick >= 30);
  if (c.nbrTick < -1e8 || stale) buildNeighbours(p);
  return c.nbr;
}

function buildNeighbours(p: PCtx): void {
  const { world } = p;
  const c = p.cache;
  c.nbr = new Map();
  c.nbrTick = world.tick;
  c.nbrDirty = false;
  const CELL = TUNE.neighbourDist;
  const buckets = new Map<number, Settlement[]>();
  const key = (cx: number, cy: number) => cx + cy * 4096;
  for (const s of world.settlements.values()) {
    if (!realmOf(p, s.realmId)) continue;
    const k = key(Math.floor(s.x / CELL), Math.floor(s.y / CELL));
    const b = buckets.get(k);
    if (b) b.push(s);
    else buckets.set(k, [s]);
  }
  const naval = new Map<Id, boolean>();
  const sets = new Map<Id, Set<Id>>();
  for (const s of buckets.values()) {
    for (const a of s) {
      let nv = naval.get(a.realmId);
      if (nv === undefined) {
        const r = world.realms.get(a.realmId);
        nv = r ? cultureMod(p, r.cultureId, 'navalRange') > 0 : false;
        naval.set(a.realmId, nv);
      }
      const reach = nv && isCoastal(world, a.x, a.y) ? TUNE.navalDist : TUNE.neighbourDist;
      const span = Math.ceil(reach / CELL);
      const cx = Math.floor(a.x / CELL);
      const cy = Math.floor(a.y / CELL);
      for (let dy = -span; dy <= span; dy++) {
        for (let dx = -span; dx <= span; dx++) {
          const b = buckets.get(key(cx + dx, cy + dy));
          if (!b) continue;
          for (const t of b) {
            if (t.realmId === a.realmId) continue;
            if (dist(a.x, a.y, t.x, t.y) > reach) continue;
            let set = sets.get(a.realmId);
            if (!set) sets.set(a.realmId, (set = new Set()));
            set.add(t.realmId);
            // land contact is symmetric; sea reach only counts for the seafarer
            if (reach <= TUNE.neighbourDist) {
              let back = sets.get(t.realmId);
              if (!back) sets.set(t.realmId, (back = new Set()));
              back.add(a.realmId);
            }
          }
        }
      }
    }
  }
  for (const [k, v] of sets) c.nbr.set(k, [...v]);
}

/** Independent neighbouring powers of a realm (its whole vassal tree considered). */
export function targetsOf(p: PCtx, r: Realm): Realm[] {
  const nbr = neighbourMap(p);
  const tree = realmTree(p.world, r.id);
  const treeIds = new Set(tree.map((x) => x.id));
  const out = new Map<Id, Realm>();
  for (const m of tree) {
    for (const n of nbr.get(m.id) ?? []) {
      const top = topLiege(p.world, n);
      if (treeIds.has(top)) continue;
      const t = realmOf(p, top);
      if (t && !t.landless && !t.ext.rebel) out.set(top, t);
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function heritageOf(p: PCtx, cultureId: Id): Id {
  const c = p.world.cultures.get(cultureId);
  return c ? c.heritageId : cultureId;
}

function treeSettlements(p: PCtx, r: Realm): Settlement[] {
  const out: Settlement[] = [];
  for (const m of realmTree(p.world, r.id)) {
    for (const sid of m.settlementIds) {
      const s = p.world.settlements.get(sid);
      if (s) out.push(s);
    }
  }
  return out;
}

/** Settlements of `t` closest to `r`'s lands. */
function borderSettlements(p: PCtx, r: Realm, t: Realm, count: number, skip: Set<Id> = new Set()): Settlement[] {
  const mine = treeSettlements(p, r);
  const theirs = treeSettlements(p, t).filter((s) => !skip.has(s.id));
  const scored = theirs.map((s) => {
    let d = Infinity;
    for (const m of mine) d = Math.min(d, dist(m.x, m.y, s.x, s.y));
    return { s, d };
  });
  scored.sort((a, b) => a.d - b.d);
  return scored.slice(0, count).map((x) => x.s);
}

function armyStrength(p: PCtx, r: Realm, exclude: Set<Id>): number {
  let tot = strengthOf(p, r.id);
  for (const a of alliesOf(p, r.id)) if (!exclude.has(a)) tot += strengthOf(p, a);
  return tot;
}

// ---------------------------------------------------------------------------------------------
// Per-realm monthly evaluation
// ---------------------------------------------------------------------------------------------

export function evaluateRealm(p: PCtx, r: Realm): void {
  if (r.landless || r.ext.rebel || !charOf(p, r.rulerId)) return;
  if (r.liegeId !== null) return evaluateVassal(p, r);
  const pers = personalityOf(p, r.rulerId);
  const targets = targetsOf(p, r);
  if (targets.length === 0) return;
  diplomacy(p, r, pers, targets);
  fabricateClaims(p, r, pers, targets);
  peacefulVassal(p, r, pers, targets);
  considerWar(p, r, pers, targets);
}

function evaluateVassal(p: PCtx, v: Realm): void {
  const L = realmOf(p, v.liegeId);
  if (!L || v.landless) return;
  const sv = strengthOf(p, v.id);
  const sl = strengthOf(p, L.id);
  if (!(L.stability < 40 || sl < sv * 1.2) || !p.rng.chance(0.03)) return;
  const nbr = neighbourMap(p).get(v.id) ?? [];
  let best: Realm | undefined;
  let bo = 10;
  for (const n of nbr) {
    const S = realmOf(p, topLiege(p.world, n));
    if (!S || S.id === L.id || S.id === v.id || S.landless) continue;
    if (strengthOf(p, S.id) <= 2 * sl) continue;
    const o = opinion(p, v.id, S.id) + (S.religionId === v.religionId ? 10 : 0);
    if (o > bo) {
      bo = o;
      best = S;
    }
  }
  if (!best) return;
  const before = realmFullName(v);
  setLiege(p, v.id, best.id);
  if (v.liegeId === best.id) {
    addOpinion(p, v.id, L.id, -15);
    chron(p, 'politics', 1, `The ${before} forsakes the ${realmFullName(L)} and swears fealty to the ${realmFullName(best)}.`, [
      { type: 'realm', id: v.id },
      { type: 'realm', id: best.id },
    ]);
  }
}

// ---------------------------------------------------------------------------------------------
// Diplomacy
// ---------------------------------------------------------------------------------------------

function diplomacy(p: PCtx, r: Realm, pers: Personality, targets: Realm[]): void {
  const { rng, world } = p;
  const myStr = strengthOf(p, r.id);
  const allies = alliesOf(p, r.id);

  // break stale alliances
  for (const aid of allies) {
    const a = realmOf(p, aid);
    if (!a) continue;
    const o = opinion(p, r.id, aid);
    if (atWar(p, r.id, aid) || (o < 0 && rng.chance(0.1)) || rng.chance(0.001)) {
      setAlliance(p, r.id, aid, false);
      addOpinion(p, r.id, aid, -5);
    }
  }

  // balance of power: look for allies against the strongest neighbour
  let threat: Realm | undefined;
  let ts = 0;
  for (const t of targets) {
    const s = strengthOf(p, t.id);
    if (s > ts) {
      ts = s;
      threat = t;
    }
  }
  const threatened = !!threat && ts > myStr * 1.6;
  const maxAllies = r.rank >= 3 ? 3 : r.rank >= 1 ? 2 : 1;
  const current = alliesOf(p, r.id);
  if (current.length < maxAllies && rng.chance((threatened ? 0.08 : 0.02) * (1 + pers.sociability * 0.5))) {
    const pool = new Map<Id, Realm>();
    for (const t of targets) pool.set(t.id, t);
    for (const t of targets) {
      for (const n of neighbourMap(p).get(t.id) ?? []) {
        const top = realmOf(p, topLiege(world, n));
        if (top && !top.landless && !top.ext.rebel) pool.set(top.id, top);
      }
    }
    const myTree = new Set(realmTree(world, r.id).map((x) => x.id));
    let best: Realm | undefined;
    let bs = 0.45;
    for (const c of pool.values()) {
      if (myTree.has(c.id) || current.includes(c.id) || (threat && c.id === threat.id)) continue;
      if (atWar(p, r.id, c.id)) continue;
      const rel = relation(p, r.id, c.id);
      if (rel.truceUntil > world.tick && rel.opinion < 0) continue;
      if (relation(p, c.id, r.id).rivalry || rel.rivalry) continue;
      const o = opinion(p, c.id, r.id);
      if (o < 0) continue;
      let sc = opinion(p, r.id, c.id) / 100 + rel.marriageTies * 0.2;
      if (c.religionId === r.religionId) sc += 0.2;
      if (heritageOf(p, c.cultureId) === heritageOf(p, r.cultureId)) sc += 0.15;
      if (threatened && threat && !alliesOf(p, c.id).includes(threat.id) && strengthOf(p, c.id) > myStr * 0.4) sc += 0.35;
      if (alliesOf(p, c.id).length >= (c.rank >= 3 ? 3 : c.rank >= 1 ? 2 : 1)) continue;
      if (sc > bs) {
        bs = sc;
        best = c;
      }
    }
    if (best) {
      setAlliance(p, r.id, best.id, true);
      addOpinion(p, r.id, best.id, 10);
      if (r.rank >= 2 && best.rank >= 2) {
        chron(p, 'politics', 1, `The ${realmFullName(r)} and the ${realmFullName(best)} enter an alliance.`, [
          { type: 'realm', id: r.id },
          { type: 'realm', id: best.id },
        ]);
      }
    }
  }

  // trade pacts, rivalries, tribute
  for (const t of targets) {
    const rel = relation(p, r.id, t.id);
    const o = opinion(p, r.id, t.id);
    const war = atWar(p, r.id, t.id);
    const tStr = strengthOf(p, t.id);
    if (rel.tradePact && (war || o < -10)) {
      rel.tradePact = false;
      relation(p, t.id, r.id).tradePact = false;
    } else if (!rel.tradePact && !war && o >= 15 && rng.chance(0.04)) {
      rel.tradePact = true;
      relation(p, t.id, r.id).tradePact = true;
      addOpinion(p, r.id, t.id, 4);
    }
    if (rel.rivalry) {
      if (!war && (o > 20 || rng.chance(0.005))) {
        rel.rivalry = false;
        relation(p, t.id, r.id).rivalry = false;
      }
    } else if (!rel.alliance) {
      const ratio = tStr / Math.max(1, myStr);
      if (ratio > 0.6 && ratio < 1.6 && (hostility(p, r.religionId, t.religionId) > 0.4 || acceptance(p, r.cultureId, t.cultureId) < 0.4)) {
        let count = 0;
        for (const k in r.relations) if (r.relations[k].rivalry) count++;
        if (count < 2 && rng.chance(0.03)) {
          rel.rivalry = true;
          relation(p, t.id, r.id).rivalry = true;
        }
      }
    }
    // weak realms beside a giant pay tribute to be left alone
    if (rel.paysTributeTo) {
      if (myStr > tStr * 0.6 || o < -40) {
        if (rng.chance(0.1)) rel.paysTributeTo = false;
      }
    } else if (!war && tStr > myStr * 3.3 && !rel.alliance && myStr > 0 && rng.chance(0.008)) {
      rel.paysTributeTo = true;
      addOpinion(p, r.id, t.id, 10);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------------------------

function fabricateClaims(p: PCtx, r: Realm, pers: Personality, targets: Realm[]): void {
  const ruler = charOf(p, r.rulerId);
  if (!ruler) return;
  const skill = ruler.skills.stewardship + ruler.skills.intrigue;
  const primitive = r.government === 'tribal' || r.government === 'chiefdom' || r.government === 'nomadic';
  const chance = (TUNE.claimBase + 0.012 * Math.max(0, pers.ambition) + skill / 1500) * (primitive ? 0.4 : 1);
  if (!p.rng.chance(chance)) return;
  const weights = targets.map((t) => {
    const rel = relation(p, r.id, t.id);
    if (rel.alliance) return 0;
    return Math.max(0.1, 1 - opinion(p, r.id, t.id) / 100);
  });
  const t = p.rng.weighted(targets, weights);
  if (!t) return;
  const sets = borderSettlements(p, r, t, 3, new Set(r.claims));
  if (sets.length) addClaim(p, r.id, sets[Math.min(sets.length - 1, p.rng.int(0, 1))].id);
}

// ---------------------------------------------------------------------------------------------
// Peaceful vassalisation
// ---------------------------------------------------------------------------------------------

function peacefulVassal(p: PCtx, r: Realm, pers: Personality, targets: Realm[]): void {
  if (r.rank < 1 || !p.rng.chance(0.015 * (1 + Math.max(0, pers.sociability)))) return;
  const myStr = strengthOf(p, r.id);
  const h = heritageOf(p, r.cultureId);
  for (const t of targets) {
    if (t.liegeId !== null || t.rank >= r.rank + (r.rank >= 3 ? 0 : 1) || t.vassalIds.length > 1) continue;
    if (heritageOf(p, t.cultureId) !== h) continue;
    if (strengthOf(p, t.id) * 2.5 > myStr) continue;
    if (atWar(p, r.id, t.id) || relation(p, r.id, t.id).alliance) continue;
    if (opinion(p, t.id, r.id) < 15) continue;
    setLiege(p, t.id, r.id);
    if (t.liegeId === r.id) {
      addOpinion(p, t.id, r.id, 10);
      chron(p, 'politics', r.rank >= 3 && t.rank >= 2 ? 2 : 1, `The ${realmFullName(t)} swears fealty to the ${realmFullName(r)}.`, [
        { type: 'realm', id: t.id },
        { type: 'realm', id: r.id },
      ]);
    }
    return;
  }
}

// ---------------------------------------------------------------------------------------------
// War
// ---------------------------------------------------------------------------------------------

interface Option {
  kind: CasusBelliKind;
  base: number;
  /** extra legitimacy cost when declared */
  cost: number;
  settlements: Id[];
}

function ownedBy(p: PCtx, sid: Id, treeIds: Set<Id>): boolean {
  const s = p.world.settlements.get(sid);
  return !!s && treeIds.has(s.realmId);
}

export function considerWar(p: PCtx, r: Realm, pers: Personality, targets: Realm[]): Realm | null {
  const { world, rng } = p;
  const tick = world.tick;
  if (tick < r.ext.restUntil || tick - r.ext.lastDeclared < TUNE.declareGap) return null;
  const myWars = warsOf(p, r.id);
  if (myWars.length >= 2) return null;
  const culture = world.cultures.get(r.cultureId);
  const ethos = culture?.ethos;
  const primitive = r.government === 'tribal' || r.government === 'chiefdom' || r.government === 'nomadic';
  const warlike = ethos === 'warlike' || (culture?.values.militarism ?? 0) > 0.35;
  const raider =
    ethos === 'warlike' || ethos === 'nomadic' || ethos === 'seafaring' || r.government === 'nomadic' || (primitive && pers.boldness > 0.1);
  const warDes = clamp(1 + cultureMod(p, r.cultureId, 'warDesire') + (culture?.values.militarism ?? 0) * 0.25, 0.4, 2);
  const persMult = clamp(1 + pers.boldness * 0.3 + pers.ambition * 0.3 + pers.greed * 0.1 - pers.rationality * 0.1, 0.4, 1.8);
  const pace = r.rank <= 1 ? 1.3 : r.rank >= 3 ? 0.7 : 1;
  const base = persMult * warDes * pace;
  const rulerClaims = charOf(p, r.rulerId)?.claims ?? [];
  const wealth = r.treasury + r.income * 6;
  const myTree = new Set(realmTree(world, r.id).map((x) => x.id));
  const myAllies = alliesOf(p, r.id);
  const zeal = Math.max(0, pers.zeal);

  const cands: { t: Realm; score: number; opt: Option }[] = [];
  for (const t of targets) {
    if (t.destroyedTick !== null || myTree.has(t.id)) continue;
    const rel = relation(p, r.id, t.id);
    if (rel.truceUntil > tick || rel.alliance || rel.paysTributeTo) continue;
    if (atWar(p, r.id, t.id)) continue;
    const tributary = relation(p, t.id, r.id).paysTributeTo;
    const tTree = new Set(realmTree(world, t.id).map((x) => x.id));
    const tAllies = alliesOf(p, t.id).filter((a) => a !== r.id && !myAllies.includes(a));
    let theirStr = strengthOf(p, t.id);
    for (const a of tAllies) theirStr += strengthOf(p, a);
    const exclude = new Set<Id>(tAllies);
    exclude.add(t.id);
    const myStr = armyStrength(p, r, exclude);
    const ratio = (myStr / Math.max(1, theirStr)) * (1 + pers.boldness * 0.2) * rng.range(0.8, 1.25);
    if (ratio < 0.55) continue;
    const sf = clamp((ratio - 0.6) / 1.2, 0.25, 1.8);
    // the same pair fighting again and again: the appetite fades
    const sinceWar = rel.lastWarTick >= 0 ? (tick - rel.lastWarTick) / years(1) : 99;
    const fresh = sinceWar < 25 ? 0.4 + 0.6 * (sinceWar / 25) : 1;

    const opts: Option[] = [];
    if (!tributary) {
      // claims
      const claimed = r.claims.filter((sid) => ownedBy(p, sid, tTree));
      if (claimed.length && ratio >= 0.8) opts.push({ kind: 'claim', base: 0.85, cost: 0, settlements: claimed.slice(0, 3) });
      else if (ratio >= 0.8) {
        let hit = false;
        for (const cid of rulerClaims) if (tTree.has(cid)) hit = true;
        if (hit) opts.push({ kind: 'claim', base: 0.7, cost: 0, settlements: [] });
      }
      // holy war: the zealous do not wait for good odds
      if (
        r.religionId !== t.religionId &&
        (ratio >= 0.7 || (zeal > 0.5 && ratio >= 0.55)) &&
        p.ctx.api.religion.canHolyWar(r.religionId, t.religionId) === true
      ) {
        opts.push({ kind: 'holy_war', base: 0.6 + zeal * 0.9 + (pers.zeal < -0.3 ? -0.25 : 0), cost: 0, settlements: [] });
      }
      // conquest
      if ((primitive || warlike) && ratio >= 0.9) opts.push({ kind: 'conquest', base: 0.8, cost: 0, settlements: [] });
      else if (ratio > 1.8 && pers.ambition > -0.2) opts.push({ kind: 'conquest', base: 0.35, cost: 6, settlements: [] });
      // raid
      if (raider && ratio >= 0.6 && (t.treasury + t.income * 6 > wealth * 0.5 || primitive)) {
        opts.push({ kind: 'raid', base: 0.55 + Math.max(0, pers.greed) * 0.25, cost: 0, settlements: [] });
      }
      // revenge
      const grudge = r.ext.grudge?.[t.id];
      if (typeof grudge === 'number' && tick - grudge < years(25) && ratio >= 0.7) {
        opts.push({ kind: 'revenge', base: (1.3 * (1 + pers.vengefulness * 0.5)) / Math.max(0.5, fresh), cost: 0, settlements: [] });
      }
    }
    // subjugation: a clearly weaker neighbour is made a tributary vassal
    if (ratio >= 2.5 && r.rank >= 1 && t.rank <= r.rank && t.settlementIds.length <= r.settlementIds.length + 1) {
      opts.push({
        kind: 'subjugation',
        base: (tributary ? 0.9 : 0.4) * (1 + pers.ambition * 0.3) * (ratio >= 3 ? 1.3 : 1),
        cost: 0,
        settlements: [],
      });
    }
    if (!opts.length) continue;

    let adj = 1;
    adj -= 0.12 * myWars.length;
    const o = opinion(p, r.id, t.id);
    if (o > 30) adj -= (o - 30) / 140;
    else if (o < -30) adj += (-30 - o) / 250;
    if (rel.rivalry) adj += 0.15;
    adj -= Math.min(0.4, rel.marriageTies * 0.12);
    let flat = 0;
    if (r.treasury < 0) flat -= r.treasury < -60 ? 0.4 : 0.2;
    if (r.stability < 35) flat -= (35 - r.stability) / 60;
    for (const opt of opts) {
      const score = opt.base * base * sf * fresh * Math.max(0.2, adj) + flat;
      if (score > 0) cands.push({ t, score, opt });
    }
  }
  const ready = cands.filter((c) => c.score >= TUNE.warThreshold);
  if (!ready.length) return null;
  let top = 0;
  for (const c of ready) top = Math.max(top, c.score);
  if (!rng.chance(clamp(TUNE.warChance * (top / 0.5), 0, 0.25))) return null;
  const pick = rng.weighted(
    ready,
    ready.map((c) => c.score * c.score),
  );
  if (!pick) return null;

  const { t, opt } = pick;
  let sids = opt.settlements;
  if (sids.length === 0 && opt.kind !== 'subjugation' && opt.kind !== 'raid' && opt.kind !== 'revenge') {
    if (opt.kind === 'holy_war') {
      const holy = treeSettlementsOf(p, t).filter((s) => s.isHolySiteOf.includes(t.religionId));
      sids = holy.slice(0, 2).map((s) => s.id);
    }
    if (sids.length === 0) sids = borderSettlements(p, r, t, r.rank >= 3 ? 3 : 2).map((s) => s.id);
  }
  const war = p.ctx.api.military.declareWar(r.id, t.id, { kind: opt.kind, targetSettlementIds: sids, claimantId: null });
  r.ext.lastDeclared = tick;
  if (!war) return null;
  if (opt.cost) r.legitimacy = Math.max(0, r.legitimacy - opt.cost);
  if (pers.honor > 0.3 && !(opt.kind === 'claim' || opt.kind === 'holy_war' || opt.kind === 'revenge')) {
    r.legitimacy = Math.max(0, r.legitimacy - 2);
  }
  return t;
}

function treeSettlementsOf(p: PCtx, r: Realm): Settlement[] {
  return treeSettlements(p, r);
}

// ---------------------------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------------------------

export function onWarEnded(p: PCtx, warId: Id, result: 'attacker' | 'defender' | 'white_peace'): void {
  const { world, rng } = p;
  const war = world.wars.get(warId);
  if (!war) return;
  const tick = world.tick;
  const all = [...war.attackers, ...war.defenders];
  for (const id of all) {
    const r = realmOf(p, id);
    if (!r) continue;
    const ends: number[] = ((r.ext.warEnds as number[] | undefined) ?? []).filter((x) => tick - x < years(25));
    ends.push(tick);
    r.ext.warEnds = ends;
    r.ext.restUntil = tick + years(rng.range(1.2, 3) + Math.min(4, (ends.length - 1) * 0.8) + Math.max(0, personalityOf(p, r.rulerId).rationality));
    r.ext.exhaust = (r.ext.exhaust ?? 0) * 0.6;
  }
  const attackerWon = result === 'attacker';
  const winners = attackerWon ? war.attackers : result === 'defender' ? war.defenders : [];
  const losers = attackerWon ? war.defenders : result === 'defender' ? war.attackers : [];
  const winLead = attackerWon ? war.attackerId : war.defenderId;
  const loseLead = attackerWon ? war.defenderId : war.attackerId;
  for (const id of winners) {
    const r = realmOf(p, id);
    if (!r) continue;
    const lead = id === winLead;
    r.ext.wins = (r.ext.wins ?? 0) + 1;
    r.prestige += lead ? 30 : 10;
    if (lead) r.ext.warLegit = Math.min(15, (r.ext.warLegit ?? 0) + 8);
  }
  for (const id of losers) {
    const r = realmOf(p, id);
    if (!r) continue;
    const lead = id === loseLead;
    r.ext.losses = (r.ext.losses ?? 0) + 1;
    r.prestige = Math.max(-100, r.prestige - (lead ? 15 : 5));
    if (lead) {
      r.ext.warLegit = Math.max(-15, (r.ext.warLegit ?? 0) - 10);
      r.stability = Math.max(0, r.stability - 5);
      const w = realmOf(p, winLead);
      if (w && result !== 'white_peace') r.ext.grudge[w.id] = tick;
    }
  }
  if (result === 'white_peace') {
    for (const id of [war.attackerId, war.defenderId]) {
      const r = realmOf(p, id);
      if (r) r.ext.warLegit = (r.ext.warLegit ?? 0) - 1;
    }
  }
  const a = world.realms.get(war.attackerId);
  const d = world.realms.get(war.defenderId);
  if (a && d) {
    relation(p, a.id, d.id).lastWarTick = tick;
    relation(p, d.id, a.id).lastWarTick = tick;
  }
  // a vassal that lost its bid for freedom keeps its head down for a generation
  if (war.cb.kind === 'independence' && result === 'defender') {
    for (const id of war.attackers) {
      const v = realmOf(p, id);
      if (v) v.ext.humbledUntil = tick + years(20);
    }
  }
  // a failed claim lapses: the pretext is spent
  if (!attackerWon && (war.cb.kind === 'claim' || war.cb.kind === 'conquest') && a && a.destroyedTick === null) {
    a.claims = a.claims.filter((c) => !war.cb.targetSettlementIds.includes(c));
  }
  // the rival's breakaway province is folded back into the crown once a claimant war is over
  if (war.cb.kind === 'civil_war' && a && a.destroyedTick === null && a.ext.claimantOf === war.defenderId) {
    const crown = realmOf(p, war.defenderId);
    if (crown && !crown.ext.dying) destroyRealmInternal(p, a.id, 'union', crown.id, true);
    else delete a.ext.claimantOf;
  }
  void num;
  void isAlive;
}

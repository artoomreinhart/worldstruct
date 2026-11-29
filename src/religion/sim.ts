// The religion simulation: conversion pressure, fervor, organisation, holy sites, heads of faith,
// extinction, divine favour drift, schisms, syncretism, court conversion.

import { Structure, DAYS_PER_MONTH } from '../core/constants';
import { dist } from '../core/grid';
import type { Character, Id, Realm, Religion, Settlement } from '../core/types';
import { addMod, clamp, dominant, isAlive, monthOf, normalizeShares, years } from '../core/util';
import { tenetsConflict, TENET_BY_ID } from './data';
import { spawnTravellers, updateUnits } from './missions';
import {
  MAX_HOLY_SITES,
  addHolySite,
  convertCharacter,
  convertSettlement,
  ensureHead,
  maybeEvolve,
  maybeOrganize,
  refreshStats,
  removeHolySiteEverywhere,
  requestBuilding,
  schism,
  statsOf,
  syncMajority,
  updateFavorState,
} from './ops';
import type { Rt } from './runtime';

// ---- tuning ----
export const STATE_PRESSURE = 0.0015; // monthly share moved toward the realm's faith (tolerance scales it)
export const TRADE_PRESSURE = 0.0006;
export const NEIGHBOUR_PRESSURE = 0.0003;
export const HOLY_SITE_PRESSURE = 0.003;
export const SCHISM_BASE = 0.006; // yearly chance per eligible faith, before modifiers
export const REFORMATION_BASE = 0.006; // yearly chance per zealous ruler of a big realm
export const MAX_LIVING_FAITHS_SOFT = 16;
export const SCHISM_MIN_FOLLOWERS = 4000;
export const REFORM_MIN_FOLLOWERS = 3000;
export const SCHISM_COOLDOWN_YEARS = 50;
export const SCHISMS_PER_DECADE = 2;
export const REABSORB_PRESSURE = 0.0025;
export const EXTINCTION_YEARS = 5;

// ---------------------------------------------------------------------------
// conversion pressure
// ---------------------------------------------------------------------------

function power(rt: Rt, g: Religion): number {
  // organised churches out-convert folk traditions; size lends weight, tiny faiths have little reach
  const size = clamp(0.95 + 0.3 * Math.log10(Math.max(100, g.followers) / 3000), 0.5, 1.3);
  return Math.max(0.15, 1 + rt.modifier(g.id, 'conversionPower')) * (g.organized ? 1.5 : 0.55) * (0.6 + (0.8 * g.fervor) / 100) * size;
}

function resistOf(rt: Rt, id: Id): number {
  const r = rt.world.religions.get(id);
  if (!r) return 1;
  return Math.max(0.3, 1 + Math.max(-0.5, rt.modifier(id, 'conversionResist')) + r.fervor / 150);
}

const NET_RIVAL = 0.7; // a rival pressure cancels this much of a faith's own

export function pressureStep(rt: Rt, s: Settlement): void {
  const { world } = rt;
  if (!s.religions) return;
  const keys = Object.keys(s.religions);
  if (keys.length === 0) return;
  const realm = world.realms.get(s.realmId);
  const press = new Map<Id, number>();
  // soft sources fade as a faith nears saturation; the state faith keeps pushing to the end
  const add = (id: number, v: number, soft = true): void => {
    const g = world.religions.get(id);
    if (!g || g.extinctTick !== null) return;
    const sat = soft ? clamp(1 - (s.religions[id] ?? 0) / 0.8, 0, 1) : 1;
    if (sat <= 0) return;
    press.set(id, (press.get(id) ?? 0) + v * sat * power(rt, g));
  };

  // the realm's state faith, harder with low tolerance
  let tol = 1;
  let stateShare = 0;
  if (realm) {
    tol = realm.tolerance ?? 1;
    add(realm.religionId, STATE_PRESSURE * (1 + (2 - tol) * 0.6), false);
    stateShare = s.religions[realm.religionId] ?? 0;
  }
  // trade partners
  const links = s.tradeLinks ?? [];
  for (let i = 0; i < links.length && i < 6; i++) {
    const o = world.settlements.get(links[i]);
    if (!o) continue;
    for (const k in o.religions) if (o.religions[k] >= 0.2) add(+k, TRADE_PRESSURE * o.religions[k]);
  }
  // neighbours (cached): what they have settled on, not what they are momentarily
  const nb = rt.neighbours(s);
  for (let i = 0; i < nb.length && i < 10; i++) {
    const o = world.settlements.get(nb[i]);
    if (!o) continue;
    const d = rt.majorityOf(o);
    if (d >= 0) add(d, NEIGHBOUR_PRESSURE * (o.religions[d] ?? 0));
    if (o.isHolySiteOf?.length) for (const h of o.isHolySiteOf) add(h, NEIGHBOUR_PRESSURE * 2);
  }
  // holy sites here
  if (s.isHolySiteOf?.length) for (const h of s.isHolySiteOf) add(h, HOLY_SITE_PRESSURE);
  // young splinters drift back to the mother faith unless a state holds them up
  for (const k in s.religions) {
    const sh = s.religions[k];
    if (sh < 0.02) continue;
    const c = world.religions.get(+k);
    if (!c || c.parentId === null || c.extinctTick !== null || realm?.religionId === c.id) continue;
    if (world.tick - c.foundedTick > years(100) || c.followers >= 6000) continue;
    const parent = world.religions.get(c.parentId);
    if (!parent || parent.extinctTick !== null) continue;
    const young = world.tick - c.foundedTick > years(8) ? 1 : 0.3;
    add(c.parentId, REABSORB_PRESSURE * sh * young * (c.followers < 1500 ? 1.6 : 1), false);
  }

  // competing pressures cancel: only a clear leader among the pushers gets through
  let top = -1;
  let topV = 0;
  let second = 0;
  for (const [g, v] of press) {
    if (v > topV) {
      second = topV;
      topV = v;
      top = g;
    } else if (v > second) second = v;
  }
  const net = (g: Id, v: number): number => v - NET_RIVAL * (g === top ? second : topV);
  // an entrenched majority resists being displaced
  const inc = rt.majorityOf(s);
  const incShare = inc >= 0 ? (s.religions[inc] ?? 0) : 0;

  const ext = rt.sext(s);
  for (const [g, p0] of press) {
    const share = s.religions[g] ?? 0;
    if (share >= 0.995) continue;
    const p = net(g, p0);
    if (p <= 0) continue;
    // average resistance of everyone else
    let rs = 0;
    let rw = 0;
    for (const k in s.religions) {
      if (+k === g) continue;
      rs += s.religions[k] * resistOf(rt, +k);
      rw += s.religions[k];
    }
    let res = rw > 0 ? rs / rw : 1;
    if (inc >= 0 && inc !== g) res *= 1 + 1.4 * incShare * incShare;
    ext.acc[g] = (ext.acc[g] ?? 0) + (p * (1 - share)) / res;
  }
  for (const k in ext.acc) {
    const g = +k;
    const a = ext.acc[g];
    const alive = world.religions.get(g)?.extinctTick === null;
    if (!alive) delete ext.acc[g];
    else if (a >= 0.01) {
      ext.acc[g] = 0;
      convertSettlement(rt, s.id, g, a);
    } else if (!press.has(g) || net(g, press.get(g) ?? 0) <= 0) {
      ext.acc[g] = a * 0.8;
      if (ext.acc[g] < 1e-5) delete ext.acc[g];
    }
  }
  // sliver minorities of small folk faiths wither away, so dead traditions can actually die out
  let withered = false;
  for (const k in s.religions) {
    const sh = s.religions[k];
    if (sh >= 0.1 || +k === inc) continue;
    const g = world.religions.get(+k);
    if (!g || g.followers >= 2500 || (g.organized && g.followers >= 800)) continue;
    if (s.isHolySiteOf?.includes(+k) && g.followers >= 600) continue;
    s.religions[k] = sh * 0.97;
    withered = true;
  }
  if (withered) normalizeShares(s.religions);
  syncMajority(rt, s);

  // forced conversion breeds resentment
  if (realm && tol < 1) {
    const nonState = 1 - stateShare;
    if (nonState > 0.25) {
      addMod(s.mods, {
        id: 'forced_conversion',
        label: 'Religious persecution',
        untilTick: world.tick + 2 * DAYS_PER_MONTH,
        effects: { unrest: 2 * nonState * (1 - tol * 0.5) },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// monthly work
// ---------------------------------------------------------------------------

/** Fervour lost (0..10 points) according to how far into the machine ages a faith's followers live. */
export function secularCooling(rt: Rt, cultureW: Record<Id, number>): number {
  let weight = 0;
  let modern = 0;
  for (const k in cultureW) {
    weight += cultureW[k];
    modern += cultureW[k] * Math.max(0, (rt.world.cultures.get(+k)?.era ?? 0) - 5);
  }
  return weight > 0 ? Math.min(10, (2 * modern) / weight) : 0;
}

function fervorStep(rt: Rt, r: Religion): void {
  const { world } = rt;
  const st = statsOf(rt, r.id);
  const followers = Math.max(1, st.followers);
  let target = 50 + 50 * rt.modifier(r.id, 'fervor');
  target += 25 * (st.persecuted / followers);
  target -= clamp(Math.log10(followers / 3000) * 10, 0, 20);
  if (st.followers > 0 && st.prosperity / followers > 60) target -= 4;
  const lastWar = (r.ext.lastHolyWarTick as number | undefined) ?? r.foundedTick;
  if (world.tick - lastWar > years(10)) target -= 3;
  if (r.ext.favorState === 'venerate' || r.ext.favorState === 'devil') target += 8;
  // faiths whose flocks live in the machine ages burn cooler: a secular age, not a godless one
  target -= secularCooling(rt, st.cultureW);
  // a living founder-prophet keeps the flame
  const founder = r.founderId !== null ? world.characters.get(r.founderId) : undefined;
  if (isAlive(founder) && founder.religionId === r.id) target += 4;
  r.fervor = clamp(r.fervor + (target - r.fervor) * 0.03, 0, 100);
}

function extinctionStep(rt: Rt, r: Religion): void {
  const { world, ctx } = rt;
  if (r.followers > 0) {
    r.ext.everFollowed = true;
    delete r.ext.zeroSince;
    return;
  }
  if (!r.ext.everFollowed && world.tick < r.foundedTick + years(2)) return;
  if (r.ext.zeroSince === undefined) r.ext.zeroSince = world.tick;
  if (world.tick - r.ext.zeroSince < years(EXTINCTION_YEARS)) return;
  r.extinctTick = world.tick;
  for (const id of r.holySites) {
    const s = world.settlements.get(id);
    if (s?.isHolySiteOf) s.isHolySiteOf = s.isHolySiteOf.filter((x) => x !== r.id);
  }
  r.holySites = [];
  r.headId = null;
  rt.invalidate();
  ctx.chronicle({
    category: 'religion',
    importance: 2,
    text: `The last ${r.adherent} are gone; ${r.name} is forgotten.`,
    x: r.originX,
    y: r.originY,
    refs: [{ type: 'religion', id: r.id }],
  });
}

function initHolySites(rt: Rt, r: Religion): void {
  const { world } = rt;
  r.holySites = r.holySites.filter((id) => world.settlements.has(id));
  if (r.holySites.length > 0 || r.followers <= 0) return;
  const st = statsOf(rt, r.id);
  let best: Settlement | undefined;
  let bd = Infinity;
  for (const s of st.sites) {
    const d = dist(s.x, s.y, r.originX, r.originY);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  if (!best) return;
  addHolySite(rt, r, best, bd <= 12 ? 'origin' : 'its largest congregation', 1);
}

function courtConversion(rt: Rt): void {
  const { world } = rt;
  const month = monthOf(world.tick);
  for (const c of world.characters.values()) {
    if (c.deathTick !== null || (month + c.id) % 12 !== 0) continue;
    if (c.realmId === null || c.role === 'prophet' || c.role === 'priest') continue;
    const realm = world.realms.get(c.realmId);
    const cap = realm ? world.settlements.get(realm.capitalId) : undefined;
    if (!cap) continue;
    const dom = dominant(cap.religions);
    if (dom < 0 || dom === c.religionId || (cap.religions[dom] ?? 0) < 0.55) continue;
    const to = world.religions.get(dom);
    if (!to || to.extinctTick !== null) continue;
    const zeal = zealOf(rt, c);
    if (rt.ctx.rng.chance(0.08 * (1 - clamp(zeal, 0, 1) * 0.85))) convertCharacter(rt, c.id, dom);
  }
}

export function zealOf(rt: Rt, c: Character): number {
  let z: unknown;
  try {
    z = rt.ctx.api.characters.personality(c.id)?.zeal;
  } catch {
    z = undefined;
  }
  if (typeof z === 'number') return z;
  return c.traits?.includes('zealous') ? 0.8 : 0.1;
}

export function monthlyReligion(rt: Rt): void {
  const { world } = rt;
  refreshStats(rt);
  rt.invalidate(); // livingFaiths cache etc.
  for (const r of Array.from(world.religions.values())) {
    if (r.extinctTick !== null) continue;
    // divine favour drifts toward 0
    if (r.divineFavor !== 0) {
      const step = Math.min(Math.abs(r.divineFavor), 0.15);
      r.divineFavor -= Math.sign(r.divineFavor) * step;
      updateFavorState(rt, r);
    }
    fervorStep(rt, r);
    initHolySites(rt, r);
    maybeOrganize(rt, r);
    if (r.doctrines.headOfFaith !== 'none') ensureHead(rt, r);
    extinctionStep(rt, r);
  }
  spawnTravellers(rt);
  courtConversion(rt);
}

// ---------------------------------------------------------------------------
// yearly work
// ---------------------------------------------------------------------------

function pickSchismSite(rt: Rt, r: Religion): Settlement | null {
  const { world, ctx } = rt;
  const st = statsOf(rt, r.id);
  let best: Settlement | null = null;
  let bestScore = -1;
  for (const s of st.sites) {
    if (s.pop < 60 || (s.religions[r.id] ?? 0) < 0.3) continue;
    let nearest = 60;
    for (const hid of r.holySites) {
      const h = world.settlements.get(hid);
      if (h) nearest = Math.min(nearest, dist(s.x, s.y, h.x, h.y));
    }
    const realm = world.realms.get(s.realmId);
    let score = 0.5 * Math.min(1.5, nearest / 40) + (s.unrest ?? 0) / 100 + ctx.rng.next() * 0.4 + s.tier * 0.08;
    if (realm && realm.religionId !== r.id) score += 0.6;
    if (r.holySites.includes(s.id)) score -= 0.8;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

function breakawayChecks(rt: Rt): void {
  const { world, ctx } = rt;
  const rng = ctx.rng;
  const st0 = rt.state();
  st0.schismLog = (st0.schismLog ?? []).filter((t) => world.tick - t < years(10));
  const living = rt.livingFaiths().length;
  const soft = living > MAX_LIVING_FAITHS_SOFT ? 0.1 : 1;
  const room = (): boolean => (rt.state().schismLog?.length ?? 0) < SCHISMS_PER_DECADE;
  // shuffled so the global cap does not always favour the oldest faiths
  const list = rng.shuffle(Array.from(world.religions.values()));
  for (const r of list) {
    if (!room()) break;
    if (r.extinctTick !== null) continue;
    const st = statsOf(rt, r.id);
    if (st.followers < SCHISM_MIN_FOLLOWERS) continue;
    if (world.tick - ((r.ext.lastBreakTick as number | undefined) ?? -1e9) < years(SCHISM_COOLDOWN_YEARS)) continue;
    const low = clamp((45 - r.fervor) / 45, 0, 1);
    const size = clamp(Math.log10(st.followers / SCHISM_MIN_FOLLOWERS) / 1.2, 0, 1.5);
    const spread = Math.min(1.5, (st.realms.size - 1) * 0.25);
    const age = clamp((world.tick - r.foundedTick) / years(100), 0.3, 1.5);
    const p = SCHISM_BASE * (1 + 2 * low) * (0.4 + size) * (1 + spread) * age * soft;
    if (!rng.chance(p)) continue;
    const site = pickSchismSite(rt, r);
    if (site) schism(rt, r.id, site.id);
  }
  // reformations from the top: a zealous ruler of a great realm
  for (const realm of Array.from(world.realms.values())) {
    if (!room()) break;
    if (realm.destroyedTick !== null || realm.rulerId === null) continue;
    if (realm.settlementIds.length < 4 && realm.rank < 3) continue;
    const faith = world.religions.get(realm.religionId);
    if (!faith || faith.extinctTick !== null) continue;
    if (world.tick - ((faith.ext.lastBreakTick as number | undefined) ?? -1e9) < years(SCHISM_COOLDOWN_YEARS)) continue;
    const ruler = world.characters.get(realm.rulerId);
    if (!isAlive(ruler) || ruler.religionId !== faith.id) continue;
    if (statsOf(rt, faith.id).followers < REFORM_MIN_FOLLOWERS) continue;
    const zeal = zealOf(rt, ruler);
    if (zeal < 0.55 || !rng.chance(REFORMATION_BASE * (0.5 + zeal) * soft)) continue;
    const cap = world.settlements.get(realm.capitalId);
    if (cap) schism(rt, faith.id, cap.id, ruler.id);
  }
}

function holySiteGrowth(rt: Rt): void {
  const { world, ctx } = rt;
  for (const r of rt.livingFaiths()) {
    const st = statsOf(rt, r.id);
    // retry buildings that never got built
    for (const id of r.holySites) {
      const s = world.settlements.get(id);
      if (s && (s.buildings?.[Structure.HolySite] ?? 0) === 0) requestBuilding(rt, s);
    }
    if (r.holySites.length === 0 || r.holySites.length >= MAX_HOLY_SITES) continue;
    if (st.followers < 800 * r.holySites.length || !ctx.rng.chance(0.15)) continue;
    let best: Settlement | null = null;
    let bestScore = 0;
    for (const s of st.sites) {
      if ((s.religions[r.id] ?? 0) < 0.5 || s.tier < 2 || r.holySites.includes(s.id)) continue;
      let far = true;
      for (const hid of r.holySites) {
        const h = world.settlements.get(hid);
        if (h && dist(h.x, h.y, s.x, s.y) < 10) far = false;
      }
      if (!far) continue;
      const score = s.pop + (world.tick - s.foundedTick) / 36;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) addHolySite(rt, r, best, 'as its congregation grows', 1);
  }
}

function syncretismStep(rt: Rt): void {
  const { world, ctx } = rt;
  const rng = ctx.rng;
  const co = rt.state().coexist;
  const seen = new Set<string>();
  for (const s of world.settlements.values()) {
    const ids: Id[] = [];
    for (const k in s.religions) if (s.religions[k] >= 0.15) ids.push(+k);
    if (ids.length < 2 || ids.length > 4) continue;
    ids.sort((a, b) => a - b);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) seen.add(`${ids[i]}-${ids[j]}`);
  }
  for (const key of Object.keys(co)) if (!seen.has(key)) delete co[key];
  for (const key of seen) co[key] = (co[key] ?? 0) + 1;
  for (const key of Object.keys(co)) {
    if (co[key] < 25 || !rng.chance(0.06)) continue;
    const [x, y] = key.split('-').map(Number);
    let a = world.religions.get(rng.chance(0.5) ? x : y);
    let b = world.religions.get(a?.id === x ? y : x);
    if (!a || !b || a.extinctTick !== null || b.extinctTick !== null) continue;
    if (!(a.doctrines.pluralism >= 1 || a.tenets.includes('syncretism'))) [a, b] = [b, a];
    if (!(a.doctrines.pluralism >= 1 || a.tenets.includes('syncretism')) || rt.hostility(a.id, b.id) >= 0.5) continue;
    if (exchange(rt, a, b)) co[key] = 0;
  }
}

function exchange(rt: Rt, a: Religion, b: Religion): boolean {
  const { ctx } = rt;
  const rng = ctx.rng;
  const at = a.holySites.length ? rt.world.settlements.get(a.holySites[0]) : undefined;
  const wantDeity = a.deities.length > 0 && b.deities.length > 0 && (a.kind === 'polytheism' || a.kind === 'henotheism') && rng.chance(0.4);
  if (wantDeity) {
    const doms = new Set(a.deities.map((d) => d.domain));
    const opts = b.deities.filter((d) => d.domain !== 'watcher' && !doms.has(d.domain) && !a.deities.some((x) => x.name === d.name));
    if (opts.length && a.deities.length < 9) {
      const d = rng.pick(opts);
      a.deities.push({ ...d });
      ctx.chronicle({
        category: 'religion',
        importance: 1,
        text: `The ${a.adherent} take ${d.name}, ${d.epithet}, of the ${b.adherent} into their own pantheon.`,
        x: at?.x,
        y: at?.y,
        refs: [{ type: 'religion', id: a.id }, { type: 'religion', id: b.id }],
      });
      rt.invalidate();
      return true;
    }
  }
  const opts = b.tenets.filter((t) => !a.tenets.includes(t) && !a.tenets.some((o) => tenetsConflict(o, t)));
  if (!opts.length) return false;
  const t = rng.pick(opts);
  if (a.tenets.length >= 5) {
    const dropOpts = a.tenets.filter((x) => x !== 'syncretism');
    a.tenets.splice(a.tenets.indexOf(rng.pick(dropOpts)), 1);
  }
  a.tenets.push(t);
  ctx.chronicle({
    category: 'religion',
    importance: 1,
    text: `${a.name} adopts the custom of ${TENET_BY_ID[t]?.name ?? t} from ${b.name}.`,
    x: at?.x,
    y: at?.y,
    refs: [{ type: 'religion', id: a.id }, { type: 'religion', id: b.id }],
  });
  rt.invalidate();
  return true;
}

export function yearlyReligion(rt: Rt): void {
  rt.clearNeighbours();
  refreshStats(rt);
  rt.invalidate();
  breakawayChecks(rt);
  for (const r of Array.from(rt.livingFaiths())) maybeEvolve(rt, r);
  holySiteGrowth(rt);
  syncretismStep(rt);
}

// ---------------------------------------------------------------------------
// daily
// ---------------------------------------------------------------------------

export function dailyReligion(rt: Rt): void {
  const { world } = rt;
  const tick = world.tick;
  for (const s of world.settlements.values()) {
    if ((tick + s.id) % DAYS_PER_MONTH === 0) pressureStep(rt, s);
  }
  updateUnits(rt);
}

// ---------------------------------------------------------------------------
// events
// ---------------------------------------------------------------------------

export function onSettlementDestroyed(rt: Rt, settlementId: Id): void {
  removeHolySiteEverywhere(rt, settlementId);
}

export function onCharacterDied(rt: Rt, characterId: Id): void {
  const { world, ctx } = rt;
  for (const r of world.religions.values()) {
    if (r.headId !== characterId) continue;
    r.headId = null;
    const c = world.characters.get(characterId);
    if (r.extinctTick === null && r.followers > 0) {
      ctx.chronicle({
        category: 'religion',
        importance: 1,
        text: `${c?.name ?? 'The head'} of ${r.name} has died.`,
        refs: [{ type: 'religion', id: r.id }],
      });
    }
    ensureHead(rt, r);
  }
}

export function onWarEnded(rt: Rt, warId: Id, result: string): void {
  const { world } = rt;
  const war = world.wars.get(warId);
  if (!war || war.cb.kind !== 'holy_war') return;
  const att = world.religions.get(world.realms.get(war.attackerId)?.religionId ?? -1);
  const def = world.religions.get(world.realms.get(war.defenderId)?.religionId ?? -1);
  if (result === 'attacker') {
    if (att) {
      att.fervor = clamp(att.fervor + 8, 0, 100);
      att.ext.lastHolyWarTick = world.tick;
    }
    if (def && def !== att) def.fervor = clamp(def.fervor - 4, 0, 100);
  } else if (result === 'defender') {
    if (att) att.fervor = clamp(att.fervor - 3, 0, 100);
    if (def && def !== att) def.fervor = clamp(def.fervor + 3, 0, 100);
  }
}

export function onSettlementFounded(rt: Rt, settlementId: Id): void {
  const { world } = rt;
  const s = world.settlements.get(settlementId);
  if (!s) return;
  for (const k in s.religions) {
    const r = world.religions.get(+k);
    if (!r || r.extinctTick !== null || r.holySites.length > 0) continue;
    if (dist(s.x, s.y, r.originX, r.originY) <= 12 && s.religions[k] >= 0.5) addHolySite(rt, r, s, 'origin', 1);
  }
}

export type { Realm };

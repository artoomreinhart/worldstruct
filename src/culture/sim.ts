// Culture simulation systems: assimilation, research & eras, value drift, traditions, divergence,
// hybridisation and bookkeeping.

import type { Ctx } from '../core/api';
import { DAYS_PER_MONTH, MAX_ERA, Structure, Biome } from '../core/constants';
import { clamp, dominant, normalizeShares, shiftShares, topLiege, years } from '../core/util';
import type { Culture, CultureValues, Id, Settlement } from '../core/types';
import { ERA_COMPLETE, INNOVATIONS, INNOVATION_BY_ID, INNOV_BY_ERA, RESEARCH_COST, eraName } from './catalog';
import { CultureEngine, MAX_TRADITIONS, worldExt, type HistStats } from './engine';

// ---- tuning ----
/** Base fraction of the non-target population that converts per year (before modifiers). */
export const ASSIM_YEARLY = 0.012;
/** Months a pair of cultures must each hold 30-65% of a settlement before a hybrid can arise. */
export const HYBRID_MONTHS = 240;
/** Chance per month once eligible (~2.4%/year). */
export const HYBRID_CHANCE = 0.002;
/** Years a settlement must be separated from its culture's core before it can diverge. */
export const ISO_YEARS = 25;
/** Chance per year that an eligible, long-separated group splits off. */
export const DIVERGE_CHANCE = 0.05;
export const MIN_SETTLEMENTS_TO_DIVERGE = 6;
/** Years between two divergences out of the same parent culture. */
export const DIVERGE_COOLDOWN_YEARS = 40;
/** A daughter culture needs at least this many people (and 2 settlements, or one proper town). */
export const MIN_DAUGHTER_POP = 350;
/** A settlement's recorded majority culture only flips with this much clear margin ... */
export const FLIP_MARGIN = 0.1;
/** ... and at most once per this many years. */
export const FLIP_COOLDOWN_YEARS = 5;
export const MAX_LIVING_CULTURES = 60;
/** Regional divergence tapers off as the number of living cultures nears ~15% of the settlement count (14..36). */
export const softCultureTarget = (settlements: number): number => clamp(Math.round(settlements * 0.15), 14, 36);
/** A daughter culture that stays below this many people for decades folds back into its parent. */
export const REABSORB_POP = 220;
export const REABSORB_AGE_YEARS = 45;
/** Years a freshly diverged people resists re-absorption by the (kindred) realm culture. */
export const SHIELD_YEARS = 120;
/**
 * Research points a year flow freely up to this rate; beyond it a culture's size and urbanisation pay off
 * ever less (exponent below), so that huge late-era peoples do not race through history.
 */
export const RESEARCH_KNEE = 8;
export const RESEARCH_DAMPING = 0.35;
/** From this era on the world is small enough that even peoples with no direct contact catch up. */
export const GLOBAL_DIFFUSION_ERA = 6;

/** Research points a year from sheer numbers and urban life, before techSpeed and diffusion. */
export function researchBase(pop: number, towns: number, cities: number, libraries: number): number {
  const raw = 0.5 + 0.5 * Math.log(1 + pop / 150) + 0.25 * towns + 0.6 * cities + 0.3 * libraries;
  return raw <= RESEARCH_KNEE ? raw : RESEARCH_KNEE * Math.pow(raw / RESEARCH_KNEE, RESEARCH_DAMPING);
}

interface SExt {
  maj: Id;
  pair: string;
  mo: number;
  iso: number;
  /** tick until which a newly diverged people resists re-absorption by a kindred realm culture */
  shield: number;
  /** earliest tick the recorded majority may flip again */
  flip: number;
}

interface CStat {
  pop: number;
  towns: number;
  cities: number;
  libs: number;
  dom: Settlement[];
  trade: number;
  tradeN: number;
  wars: number;
  warRealms: number;
  cityPop: number;
  contacts: Set<Id>;
}

export function install(ctx: Ctx, eng: CultureEngine): void {
  const { world } = ctx;
  const rng = ctx.rng;

  const sExt = (s: Settlement): SExt => {
    let e = s.ext.culture as SExt | undefined;
    if (!e) {
      e = { maj: dominant(s.cultures), pair: '', mo: 0, iso: 0, shield: 0, flip: 0 };
      s.ext.culture = e;
    }
    return e;
  };

  const cname = (id: Id): string => world.cultures.get(id)?.name ?? 'unknown folk';

  const moveShare = (sh: Record<Id, number>, from: Id, to: Id, frac: number): void => {
    const amt = (sh[from] ?? 0) * frac;
    if (amt <= 0) return;
    sh[from] -= amt;
    sh[to] = (sh[to] ?? 0) + amt;
    normalizeShares(sh);
  };

  const announceFlip = (s: Settlement, from: Id, to: Id): void => {
    ctx.events.emit('settlementCultureChanged', { settlementId: s.id, fromId: from, toId: to });
    ctx.chronicle({
      category: 'culture',
      importance: s.tier >= 3 ? 2 : 1,
      text: `The people of ${s.name} adopt the ways of the ${cname(to)}, forsaking the ${cname(from)}.`,
      x: s.x,
      y: s.y,
      refs: [{ type: 'settlement', id: s.id }, { type: 'culture', id: to }],
    });
  };

  /**
   * The recorded majority only changes with hysteresis: the old majority must have lost its place by a clear
   * margin and the last change must be a few years back (unless the old majority has vanished outright).
   */
  function recordMajority(s: Settlement, st: SExt, now: Id): void {
    const sh = s.cultures;
    const oldShare = st.maj >= 0 ? (sh[st.maj] ?? 0) : 0;
    if (oldShare > 0.005) {
      if ((sh[now] ?? 0) - oldShare < FLIP_MARGIN || world.tick < st.flip) return;
    }
    if (st.maj >= 0) announceFlip(s, st.maj, now);
    st.maj = now;
    st.iso = 0;
    st.flip = world.tick + years(FLIP_COOLDOWN_YEARS);
  }

  // ------------------------------------------------------------------ settlement step (monthly per settlement)

  function processSettlement(s: Settlement): void {
    const sh = s.cultures;
    const ids = Object.keys(sh).map(Number);
    if (!ids.length) return;
    const st = sExt(s);
    const dom = dominant(sh);
    if (st.maj !== dom) recordMajority(s, st, dom);
    if (ids.length < 2) {
      st.pair = '';
      st.mo = 0;
      return;
    }

    // ---- assimilation
    const realm = world.realms.get(s.realmId);
    let target = realm && realm.destroyedTick === null ? realm.cultureId : -1;
    const tc = world.cultures.get(target);
    if (!tc || tc.extinctTick !== null) target = dom;
    const sizeF = 1 / (1 + s.pop / 5000);
    const tradeF = 1 + 0.08 * Math.min(6, s.tradeLinks.length);
    const monthly = ASSIM_YEARLY / 12;
    const power = 1 + eng.modifier(target, 'assimilationPower');
    const rate = (c: Id, to: Id, pw: number): number => {
      const acc = eng.acceptance(c, to);
      const res = 1 + eng.modifier(c, 'assimilationResist');
      const pf = clamp(pw / res, 0.4, 2.5);
      const conform = 0.5 + (sh[to] ?? 0);
      return monthly * (0.4 + 2 * acc) * pf * conform * sizeF * tradeF;
    };
    const shielded = st.shield > world.tick;
    let flow = 0;
    for (const c of ids) {
      if (c === target) continue;
      let f = sh[c] * rate(c, target, power) * (target !== dom ? 0.8 : 1);
      if (shielded && eng.acceptance(c, target) >= 0.5) f *= 0.15;
      flow += f;
    }
    if (flow > 0) shiftShares(sh, target, Math.min(flow, 0.02));
    if (dom !== target && sh[dom] !== undefined) {
      // everyone who is neither the realm's people nor the local majority drifts toward the majority
      const mp = 1 + eng.modifier(dom, 'assimilationPower');
      let f2 = 0;
      for (const c of ids) if (c !== target && c !== dom && sh[c]) f2 += sh[c] * rate(c, dom, mp) * 0.8;
      if (f2 > 0) shiftShares(sh, dom, Math.min(f2, 0.02));
    }

    const nd = dominant(sh);
    if (nd !== st.maj) recordMajority(s, st, nd);

    // ---- hybridisation tracking: two cultures each holding 30-65% for decades
    let a = -1;
    let b = -1;
    let sa = 0;
    let sb = 0;
    for (const k in sh) {
      const v = sh[k];
      if (v > sa) { b = a; sb = sa; a = +k; sa = v; }
      else if (v > sb) { b = +k; sb = v; }
    }
    // kindred peoples (parent / daughter / same branch) simply merge by assimilation; only truly different folk blend
    if (a >= 0 && b >= 0 && sa <= 0.65 && sb >= 0.3 && sa >= 0.3 && eng.acceptance(a, b) < 0.6) {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (st.pair === key) st.mo++;
      else { st.pair = key; st.mo = 0; }
      if (st.mo >= HYBRID_MONTHS && rng.chance(HYBRID_CHANCE)) spawnHybrid(s, a, b);
    } else {
      st.pair = '';
      st.mo = 0;
    }
  }

  function spawnHybrid(s: Settlement, aId: Id, bId: Id): void {
    const A = world.cultures.get(aId);
    const B = world.cultures.get(bId);
    if (!A || !B) return;
    const wx = worldExt(world);
    const key = aId < bId ? `${aId},${bId}` : `${bId},${aId}`;
    let h = world.cultures.get(wx.hybrids[key] ?? -1);
    if (h && h.extinctTick !== null) h = undefined;
    if (!h) {
      if (eng.living().length >= Math.min(MAX_LIVING_CULTURES, softCultureTarget(world.settlements.size) + 6)) return;
      // the larger culture is the "first" parent
      const [p1, p2] = A.population >= B.population ? [A, B] : [B, A];
      h = eng.createCulture({ originX: s.x, originY: s.y, parentId: p1.id, hybridWithId: p2.id });
      wx.hybrids[key] = h.id;
      ctx.chronicle({
        category: 'culture',
        importance: 2,
        text: `In ${s.name}, the ${A.name} and the ${B.name} blend into a new people, the ${h.name}.`,
        x: s.x,
        y: s.y,
        refs: [{ type: 'culture', id: h.id }, { type: 'settlement', id: s.id }],
      });
    }
    // seed the hybrid here and in similar neighbouring settlements
    const hid = h.id;
    const mix = (t: Settlement, f: number): void => {
      moveShare(t.cultures, aId, hid, f);
      moveShare(t.cultures, bId, hid, f);
    };
    mix(s, 0.5);
    for (const o of world.settlements.values()) {
      if (o === s) continue;
      const dx = o.x - s.x;
      const dy = o.y - s.y;
      if (dx * dx + dy * dy > 14 * 14) continue;
      if ((o.cultures[aId] ?? 0) >= 0.15 && (o.cultures[bId] ?? 0) >= 0.15) mix(o, 0.35);
    }
    const se = sExt(s);
    se.pair = '';
    se.mo = 0;
    se.maj = dominant(s.cultures);
  }

  // ------------------------------------------------------------------ monthly bookkeeping

  function refreshPopulation(): void {
    const pops = new Map<Id, number>();
    for (const s of world.settlements.values()) {
      for (const k in s.cultures) pops.set(+k, (pops.get(+k) ?? 0) + s.pop * s.cultures[k]);
    }
    for (const c of world.cultures.values()) {
      const p = pops.get(c.id) ?? 0;
      c.population = Math.round(p);
      if (p < 1 && c.ext.merged && c.extinctTick === null) {
        c.extinctTick = world.tick; // folded back into its parent: no obituary
      } else if (p >= 1) {
        c.ext.lastAlive = world.tick;
        if (c.extinctTick !== null) c.extinctTick = null; // survivors resurfaced
      } else if (c.extinctTick === null) {
        const last = (c.ext.lastAlive as number | undefined) ?? c.foundedTick;
        if (world.tick - last >= years(5)) {
          c.extinctTick = world.tick;
          ctx.chronicle({
            category: 'culture',
            importance: 2,
            text: `The ${c.name} people vanish from the world, their tongue and customs forgotten.`,
            x: c.originX,
            y: c.originY,
            refs: [{ type: 'culture', id: c.id }],
          });
        }
      }
    }
  }

  // ------------------------------------------------------------------ yearly pass

  function gatherStats(): Map<Id, CStat> {
    const stats = new Map<Id, CStat>();
    const get = (id: Id): CStat => {
      let s = stats.get(id);
      if (!s) {
        s = { pop: 0, towns: 0, cities: 0, libs: 0, dom: [], trade: 0, tradeN: 0, wars: 0, warRealms: 0, cityPop: 0, contacts: new Set() };
        stats.set(id, s);
      }
      return s;
    };
    const domOf = new Map<Id, Id>();
    const grid = new Map<number, Settlement[]>();
    const CELL = 14;
    const gw = Math.ceil(world.width / CELL) + 2;
    const seenRealm = new Map<Id, Set<Id>>();
    for (const s of world.settlements.values()) {
      const d = dominant(s.cultures);
      domOf.set(s.id, d);
      const lib = s.buildings?.[Structure.Library] ?? 0;
      const realm = world.realms.get(s.realmId);
      for (const k in s.cultures) {
        const share = s.cultures[k];
        const st = get(+k);
        st.pop += s.pop * share;
        if (s.tier === 2) st.towns += share;
        if (s.tier >= 3) { st.cities += share; st.cityPop += s.pop * share; }
        st.libs += lib * share;
        if (share >= 0.2) {
          st.trade += s.tradeLinks.length * share;
          st.tradeN += share;
        }
        if (share >= 0.5) st.dom.push(s);
        if (realm && share >= 0.3) {
          let seen = seenRealm.get(+k);
          if (!seen) seenRealm.set(+k, (seen = new Set()));
          if (!seen.has(realm.id)) {
            seen.add(realm.id);
            st.wars += realm.warIds.length;
            st.warRealms++;
          }
        }
      }
      const cx = Math.floor(s.x / CELL) + 1;
      const cy = Math.floor(s.y / CELL) + 1;
      const key = cy * gw + cx;
      const arr = grid.get(key);
      if (arr) arr.push(s);
      else grid.set(key, [s]);
    }
    const link = (a: Id, b: Id): void => {
      if (a < 0 || b < 0 || a === b) return;
      get(a).contacts.add(b);
      get(b).contacts.add(a);
    };
    for (const s of world.settlements.values()) {
      const d = domOf.get(s.id)!;
      // multi-cultural settlement: its cultures are in contact
      const ks = Object.keys(s.cultures).filter((k) => s.cultures[+k] >= 0.15);
      for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) link(+ks[i], +ks[j]);
      for (const tid of s.tradeLinks) {
        const t = world.settlements.get(tid);
        if (t) link(d, domOf.get(t.id) ?? -1);
      }
      const cx = Math.floor(s.x / CELL) + 1;
      const cy = Math.floor(s.y / CELL) + 1;
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          const arr = grid.get(gy * gw + gx);
          if (!arr) continue;
          for (const o of arr) {
            if (o === s) continue;
            const dx = o.x - s.x;
            const dy = o.y - s.y;
            if (dx * dx + dy * dy <= CELL * CELL) link(d, domOf.get(o.id) ?? -1);
          }
        }
      }
    }
    return stats;
  }

  // ---- research

  function candidates(c: Culture): { id: string; w: number }[] {
    const out: { id: string; w: number }[] = [];
    const known = new Set(c.innovations);
    const env = (c.ext.env as string[]) ?? [];
    for (const d of INNOVATIONS) {
      if (known.has(d.id) || d.era > c.era + 1) continue;
      if (d.req && !d.req.every((r) => known.has(r))) continue;
      let w = d.era < c.era ? 1.5 : d.era === c.era ? 1 : 0.2;
      if (d.aff?.includes(c.ethos)) w *= 2;
      if (d.env?.some((e) => env.includes(e))) w *= 1.8;
      out.push({ id: d.id, w });
    }
    return out;
  }

  function unlock(c: Culture, id: string): void {
    c.innovations.push(id);
    eng.invalidate(c.id);
    const d = INNOVATION_BY_ID.get(id);
    ctx.chronicle({
      category: 'discovery',
      importance: 1,
      text: `The ${c.name} discover ${d?.name ?? id}.`,
      x: c.originX,
      y: c.originY,
      refs: [{ type: 'culture', id: c.id }],
    });
    for (let guard = 0; guard < 6 && c.era < MAX_ERA; guard++) {
      const list = INNOV_BY_ERA[c.era];
      const have = list.filter((i) => c.innovations.includes(i.id)).length;
      if (have < Math.ceil(list.length * ERA_COMPLETE)) break;
      c.era++;
      const wx = worldExt(world);
      const first = wx.eraFirst[c.era] === undefined;
      if (first) wx.eraFirst[c.era] = c.id;
      ctx.chronicle({
        category: 'culture',
        // a small people catching up with what others have long known is no great news
        importance: first ? 3 : c.population >= 2000 || c.era <= 5 ? 2 : 1,
        text: first
          ? `The ${c.name} are the first people in the world to enter the ${eraName(c.era)}.`
          : `The ${c.name} enter the ${eraName(c.era)}.`,
        x: c.originX,
        y: c.originY,
        refs: [{ type: 'culture', id: c.id }],
      });
      ctx.events.emit('cultureEraAdvanced', { cultureId: c.id, era: c.era });
    }
  }

  function research(c: Culture, st: CStat, worldEra: number): void {
    let rate = researchBase(st.pop, st.towns, st.cities, st.libs);
    rate *= 1 + clamp(eng.modifier(c.id, 'techSpeed'), -0.5, 1);
    let maxEra = 0;
    for (const o of st.contacts) {
      const oc = world.cultures.get(o);
      if (oc && oc.extinctTick === null && oc.era > maxEra) maxEra = oc.era;
    }
    const gap = Math.max(0, maxEra - c.era);
    if (gap > 0) rate *= 1 + Math.min(1.2, 0.35 * gap);
    // in an industrial world, ideas reach even those who trade with no one more advanced than themselves
    const lag = worldEra - c.era;
    if (worldEra >= GLOBAL_DIFFUSION_ERA && lag >= 2) rate *= 1 + Math.min(2, 0.4 * (lag - 1));
    rate *= rng.range(0.75, 1.25);
    c.ext.rp = ((c.ext.rp as number) ?? 0) + rate;
    for (let guard = 0; guard < 3; guard++) {
      let target = c.ext.target as string | undefined;
      if (!target || c.innovations.includes(target)) {
        const cand = candidates(c);
        if (!cand.length) { c.ext.target = undefined; return; }
        // diffusion: prefer things cultures in contact already know
        for (const x of cand) {
          for (const o of st.contacts) {
            const oc = world.cultures.get(o);
            if (oc && oc.innovations.includes(x.id)) { x.w *= 2.5; break; }
          }
        }
        target = rng.weighted(cand, cand.map((x) => x.w))?.id;
        c.ext.target = target;
        if (!target) return;
      }
      const tEra = INNOVATION_BY_ID.get(target)?.era ?? 0;
      // long-established knowledge is far cheaper to learn than to discover
      const old = worldEra >= GLOBAL_DIFFUSION_ERA && worldEra - tEra >= 3 ? 0.5 : 1;
      const cost = (RESEARCH_COST[tEra] ?? RESEARCH_COST[RESEARCH_COST.length - 1]) * old;
      if (c.ext.rp < cost) return;
      c.ext.rp -= cost;
      c.ext.target = undefined;
      unlock(c, target);
    }
  }

  // ---- value drift & traditions

  function driftValues(c: Culture, st: CStat): HistStats {
    const warAvg = st.warRealms ? st.wars / st.warRealms : 0;
    const tradeAvg = st.tradeN ? st.trade / st.tradeN : 0;
    const cityFrac = st.pop > 0 ? st.cityPop / st.pop : 0;
    const ex = c.ext;
    ex.warAvg = ((ex.warAvg as number) ?? 0) * 0.85 + warAvg * 0.15;
    ex.tradeAvg = ((ex.tradeAvg as number) ?? 0) * 0.85 + tradeAvg * 0.15;
    const base = (ex.baseVals as CultureValues | undefined) ?? c.values;
    const v = c.values;
    const wa = ex.warAvg as number;
    const ta = ex.tradeAvg as number;
    v.militarism += 0.012 * (wa - 0.4);
    v.mercantilism += 0.01 * (ta / 4 - 0.4);
    // from the Industrial Age on nearly everyone is a townsman: city life stops pulling ever harder
    const urban = c.era >= 6 ? Math.min(cityFrac, 0.25) : cityFrac;
    v.tradition -= 0.008 * urban;
    v.collectivism -= 0.006 * urban;
    v.hierarchy += 0.004 * urban;
    v.xenophobia += 0.008 * (wa > 1 ? 1 : 0) - 0.008 * (ta > 2 ? 1 : 0);
    if (c.era >= 3) v.piety -= 0.002;
    // the machine ages lean secular, individualist and egalitarian; the pull of each people's roots
    // (below) keeps this a lean, so faith and custom survive
    const modern = Math.max(0, c.era - 5);
    if (modern > 0) {
      v.piety -= 0.0002 * modern;
      v.tradition -= 0.00022 * modern;
      v.collectivism -= 0.0002 * modern;
      v.hierarchy -= 0.00028 * modern;
      v.xenophobia -= 0.00012 * modern;
    }
    for (const k of Object.keys(v) as (keyof CultureValues)[]) {
      v[k] += 0.004 * (base[k] - v[k]) + rng.gauss() * 0.004;
      v[k] = clamp(v[k], -1, 1);
    }
    return { war: clamp(wa / 2, 0, 1), trade: clamp(ta / 5, 0, 1), city: clamp(cityFrac * 2, 0, 1) };
  }

  function maybeTradition(c: Culture, hist: HistStats): void {
    const next = c.ext.nextTrad as number | undefined;
    if (next === undefined) {
      c.ext.nextTrad = world.tick + years(rng.range(60, 150));
      return;
    }
    if (world.tick < next) return;
    c.ext.nextTrad = world.tick + years(rng.range(60, 150));
    const t = eng.pickTradition(c, hist);
    if (!t) return;
    if (c.traditions.length >= MAX_TRADITIONS) c.traditions.shift(); // oldest is forgotten
    c.traditions.push(t);
    eng.invalidate(c.id);
    const info = eng.api().traditionInfo(t);
    ctx.chronicle({
      category: 'culture',
      importance: 1,
      text: `The ${c.name} embrace a new custom: ${info.name}.`,
      x: c.originX,
      y: c.originY,
      refs: [{ type: 'culture', id: c.id }],
    });
  }

  // ---- divergence

  function waterBetween(a: Settlement, b: { x: number; y: number }): boolean {
    let water = 0;
    for (let i = 1; i < 12; i++) {
      const x = Math.round(a.x + ((b.x - a.x) * i) / 12);
      const y = Math.round(a.y + ((b.y - a.y) * i) / 12);
      if (x < 0 || y < 0 || x >= world.width || y >= world.height_) continue;
      if (world.biome[y * world.width + x] <= Biome.Lake) water++;
    }
    return water >= 3;
  }

  /** Single-linkage groups of settlements at `link` tiles. */
  function cluster(list: Settlement[], link: number): Settlement[][] {
    const n = list.length;
    const par = list.map((_, i) => i);
    const find = (i: number): number => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = list[i].x - list[j].x;
        const dy = list[i].y - list[j].y;
        if (dx * dx + dy * dy <= link * link) par[find(i)] = find(j);
      }
    }
    const groups = new Map<number, Settlement[]>();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      const arr = groups.get(r);
      if (arr) arr.push(list[i]);
      else groups.set(r, [list[i]]);
    }
    return Array.from(groups.values());
  }

  /**
   * Regional drift: settlements that stay far from the culture's heartland, across the water or under another
   * realm for decades slowly become a people of their own.
   */
  function diverge(c: Culture, list: Settlement[]): void {
    // heartland: the settlement with the most culture-mates within 14 tiles, centred on them
    let coreS = list[0];
    let bestK = -1;
    for (const a of list) {
      let k = 0;
      for (const b of list) {
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy <= 14 * 14) k += b.pop;
      }
      if (k > bestK) {
        bestK = k;
        coreS = a;
      }
    }
    let cx = 0;
    let cy = 0;
    let cp = 0;
    for (const b of list) {
      if (Math.hypot(b.x - coreS.x, b.y - coreS.y) > 14) continue;
      cx += b.x * b.pop;
      cy += b.y * b.pop;
      cp += b.pop;
    }
    cx /= Math.max(1, cp);
    cy /= Math.max(1, cp);
    const coreRealm = topLiege(world, coreS.realmId);
    const sepNow: Settlement[] = [];
    for (const s of list) {
      const e = sExt(s);
      const d = Math.hypot(s.x - cx, s.y - cy);
      if (d <= 12) {
        e.iso = Math.max(0, e.iso - 2);
        continue;
      }
      const cross = topLiege(world, s.realmId) !== coreRealm;
      const sep = d >= 24 || (cross && d >= 15) || (d >= 12 && waterBetween(s, { x: cx, y: cy }));
      if (sep) {
        e.iso++;
        if (e.iso >= ISO_YEARS) sepNow.push(s);
      } else e.iso = Math.max(0, e.iso - 2);
    }
    const sinceDiv = world.tick - ((c.ext.lastDiv as number | undefined) ?? c.foundedTick);
    if (sinceDiv < years(DIVERGE_COOLDOWN_YEARS) || sepNow.length === 0) return;
    const living = eng.living().length;
    if (living >= MAX_LIVING_CULTURES) return;
    const taper = clamp((softCultureTarget(world.settlements.size) + 3 - living) / 6, 0, 1);
    if (taper <= 0) return;
    const groups = cluster(sepNow, 13);
    const popOf = (a: Settlement[]): number => a.reduce((p, s) => p + s.pop * (s.cultures[c.id] ?? 0), 0);
    groups.sort((a, b) => popOf(b) - popOf(a));
    for (const group of groups) {
      const gp = popOf(group);
      const proper = group.length >= 2 || group[0].tier >= 2;
      if (!proper || gp < MIN_DAUGHTER_POP || gp > c.population * 0.75) continue;
      if (!rng.chance(DIVERGE_CHANCE * taper)) continue;
      const gx = Math.round(group.reduce((p, s) => p + s.x, 0) / group.length);
      const gy = Math.round(group.reduce((p, s) => p + s.y, 0) / group.length);
      const child = eng.createCulture({ originX: gx, originY: gy, parentId: c.id });
      for (const s of group) {
        moveShare(s.cultures, c.id, child.id, 0.9);
        const e = sExt(s);
        e.iso = 0;
        e.pair = '';
        e.mo = 0;
        e.shield = world.tick + years(SHIELD_YEARS);
        e.maj = dominant(s.cultures);
      }
      c.ext.lastDiv = world.tick;
      const lead = group.slice().sort((a, b) => b.pop - a.pop)[0];
      ctx.chronicle({
        category: 'culture',
        importance: 2,
        text: `The folk of ${lead.name}${group.length > 1 ? ' and its neighbours' : ''} drift from the ${c.name} and become a people of their own, the ${child.name}.`,
        x: lead.x,
        y: lead.y,
        refs: [{ type: 'culture', id: child.id }, { type: 'culture', id: c.id }],
      });
      return;
    }
  }

  /** Small, old daughter cultures rejoin the parent people (or its nearest living ancestor). */
  function reabsorb(c: Culture): void {
    if (c.parentId === null || c.population >= REABSORB_POP) return;
    if (world.tick - c.foundedTick < years(REABSORB_AGE_YEARS)) return;
    let parent = world.cultures.get(c.parentId);
    for (let g = 0; g < 8 && parent && parent.extinctTick !== null && parent.parentId !== null; g++) parent = world.cultures.get(parent.parentId);
    if (!parent || parent.extinctTick !== null) return;
    for (const s of world.settlements.values()) {
      if ((s.cultures[c.id] ?? 0) > 0) {
        moveShare(s.cultures, c.id, parent.id, 1);
        const e = sExt(s);
        e.maj = dominant(s.cultures);
      }
    }
    c.ext.merged = true;
    ctx.chronicle({
      category: 'culture',
      importance: 1,
      text: `The few remaining ${c.name} are absorbed back into the ${parent.name}.`,
      x: c.originX,
      y: c.originY,
      refs: [{ type: 'culture', id: c.id }, { type: 'culture', id: parent.id }],
    });
  }

  function yearly(): void {
    const stats = gatherStats();
    let worldEra = 0;
    for (const c of world.cultures.values()) if (c.extinctTick === null && c.era > worldEra) worldEra = c.era;
    // cultures first (research uses era of contacts: snapshot-free is fine)
    for (const c of world.cultures.values()) {
      if (c.extinctTick !== null) continue;
      const st = stats.get(c.id);
      if (!st || st.pop < 1) continue;
      reabsorb(c);
      if (c.ext.merged) continue;
      research(c, st, worldEra);
      const hist = driftValues(c, st);
      maybeTradition(c, hist);
      if (st.dom.length >= MIN_SETTLEMENTS_TO_DIVERGE) diverge(c, st.dom);
      else for (const s of st.dom) { const e = sExt(s); e.iso = Math.max(0, e.iso - 2); }
    }
    eng.clearAcceptance();
  }

  ctx.addSystem({
    id: 'culture',
    daily(w) {
      const t = w.tick;
      for (const s of w.settlements.values()) {
        if ((t + s.id) % DAYS_PER_MONTH === 0) processSettlement(s);
      }
    },
    monthly() {
      refreshPopulation();
    },
    yearly() {
      yearly();
    },
  });
}

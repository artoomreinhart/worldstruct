// Operations that change faiths and who follows them: conversion, schism, divine favour, holy sites,
// organisation, heads of faith, statistics.

import type { CreateReligionOpts } from '../core/api';
import { Structure } from '../core/constants';
import { dist } from '../core/grid';
import type { Character, Id, Religion, Settlement } from '../core/types';
import { clamp, dominant, isAlive, shiftShares, years } from '../core/util';
import { oldBelieversName, takenNames } from './naming';
import { applyOrganization, evolveInPlace, generateReligion, type BreakReason } from './gen';
import { Rt, type FaithStats } from './runtime';

export const MAX_HOLY_SITES = 5;

// ---------------------------------------------------------------------------
// registering faiths
// ---------------------------------------------------------------------------

export const MAJORITY_MARGIN = 0.07; // a challenger must lead the recorded majority by this share
export const MAJORITY_COOLDOWN_YEARS = 6; // between two announced flips in one settlement

const FIRST_KINDS = ['henotheism', 'monotheism', 'dualism', 'philosophy', 'pantheism', 'mystery_cult'];

function kindsSeen(rt: Rt): Set<string> {
  const st = rt.state();
  if (!st.kindsSeen) st.kindsSeen = Array.from(new Set(Array.from(rt.world.religions.values()).map((r) => r.kind)));
  return new Set(st.kindsSeen);
}

export function createReligion(rt: Rt, opts: CreateReligionOpts & { reason?: BreakReason; placeName?: string }): Religion {
  const seen = kindsSeen(rt);
  const r = generateReligion(rt, opts);
  if (!seen.has(r.kind) && FIRST_KINDS.includes(r.kind) && r.parentId !== null) r.ext.firstOfKind = true;
  if (!seen.has(r.kind)) rt.state().kindsSeen = [...seen, r.kind];
  rt.world.religions.set(r.id, r);
  rt.invalidate();
  rt.ctx.events.emit('religionCreated', { religionId: r.id, parentId: r.parentId });
  return r;
}

// ---------------------------------------------------------------------------
// conversion
// ---------------------------------------------------------------------------

export function convertSettlement(rt: Rt, settlementId: Id, religionId: Id, fraction: number): void {
  const { world } = rt;
  const s = world.settlements.get(settlementId);
  const to = world.religions.get(religionId);
  if (!s || !to || !(fraction > 0)) return;
  if (!s.religions) s.religions = {};
  const before = dominant(s.religions);
  if (before < 0) {
    s.religions = { [religionId]: 1 };
    rt.sext(s).maj = religionId;
    return;
  }
  const ext = rt.sext(s);
  if (ext.maj === undefined) ext.maj = before;
  shiftShares(s.religions, religionId, Math.min(1, fraction));
  // a decisive conversion (a miracle, a conquest of souls) may flip the record without waiting out the cooldown
  syncMajority(rt, s, fraction >= 0.25);
}

/**
 * Reconcile the settlement's recorded majority with its actual shares. The record only changes when a
 * challenger leads the incumbent by MAJORITY_MARGIN and the settlement has been quiet for the cooldown
 * (or the incumbent has all but vanished); only then do events and chronicle fire.
 */
export function syncMajority(rt: Rt, s: Settlement, force = false): void {
  const { world, ctx } = rt;
  const ext = rt.sext(s);
  const cur = dominant(s.religions);
  if (cur < 0) return;
  const rec = ext.maj;
  if (rec === undefined) {
    ext.maj = cur;
    return;
  }
  if (rec === cur) return;
  const recShare = s.religions[rec] ?? 0;
  const gone = recShare < 0.02;
  if (!gone) {
    if ((s.religions[cur] ?? 0) - recShare < MAJORITY_MARGIN) return;
    if (!force && world.tick - (ext.majTick ?? -1e9) < years(MAJORITY_COOLDOWN_YEARS)) return;
  }
  ext.maj = cur;
  ext.majTick = world.tick;
  const from = world.religions.get(rec);
  const toNow = world.religions.get(cur);
  if (!toNow) return;
  ctx.events.emit('settlementReligionChanged', { settlementId: s.id, fromId: rec, toId: cur });
  ctx.events.emit('effect', { kind: 'conversion', x: s.x, y: s.y, radius: 3, color: toNow.color });
  const big = s.tier >= 3 || (s.isHolySiteOf?.length ?? 0) > 0 || world.realms.get(s.realmId)?.capitalId === s.id;
  ctx.chronicle({
    category: 'religion',
    importance: big ? 2 : 1,
    text: from ? `${s.name} turns from ${from.name} to ${toNow.name}.` : `${s.name} turns to ${toNow.name}.`,
    x: s.x,
    y: s.y,
    refs: [
      { type: 'settlement', id: s.id },
      { type: 'religion', id: toNow.id },
    ],
  });
}

export function convertCharacter(rt: Rt, characterId: Id, religionId: Id): void {
  const { world, ctx } = rt;
  const c = world.characters.get(characterId);
  const to = world.religions.get(religionId);
  if (!c || !to || c.religionId === religionId) return;
  const from = world.religions.get(c.religionId);
  c.religionId = religionId;
  c.piety = (c.piety ?? 0) * 0.7 + 5;
  try {
    ctx.api.characters.addBio(characterId, from ? `Converts from ${from.name} to ${to.name}.` : `Embraces ${to.name}.`);
  } catch {
    /* characters module absent */
  }
}

// ---------------------------------------------------------------------------
// divine favour
// ---------------------------------------------------------------------------

export function addDivineFavor(rt: Rt, religionId: Id, delta: number): void {
  const r = rt.world.religions.get(religionId);
  if (!r || !Number.isFinite(delta)) return;
  r.divineFavor = clamp(r.divineFavor + delta, -100, 100);
  if (delta > 0) r.fervor = clamp(r.fervor + Math.min(delta * 0.25, 6), 0, 100);
  updateFavorState(rt, r);
}

export function updateFavorState(rt: Rt, r: Religion): void {
  const { ctx } = rt;
  const state = (r.ext.favorState as string | undefined) ?? 'none';
  const at = holySiteXY(rt, r);
  if (r.divineFavor >= 60 && state !== 'venerate') {
    r.ext.favorState = 'venerate';
    r.fervor = clamp(r.fervor + 10, 0, 100);
    let text: string;
    if (r.kind === 'monotheism' || r.kind === 'philosophy' || r.kind === 'pantheism') {
      r.ext.watcherIdentified = true;
      const chief = r.deities[0]?.name;
      text = chief
        ? `The ${r.adherent} declare that the Watcher Above is none other than ${chief}, who has turned his gaze upon the world.`
        : `The ${r.adherent} come to venerate the Watcher Above, whose hand they have seen in the world.`;
    } else {
      if (!r.deities.some((d) => d.domain === 'watcher')) {
        r.deities.push({ name: 'The Watcher', domain: 'watcher', sex: 'n', epithet: 'the Watcher Above' });
      }
      text = `The ${r.adherent} raise the Watcher Above into their pantheon, in thanks for the miracles of the heavens.`;
    }
    ctx.chronicle({ category: 'divine', importance: 2, text, x: at?.x, y: at?.y, refs: [{ type: 'religion', id: r.id }] });
    rt.invalidate();
  } else if (r.divineFavor <= -60 && state !== 'devil') {
    r.ext.favorState = 'devil';
    r.fervor = clamp(r.fervor + 10, 0, 100);
    ctx.chronicle({
      category: 'divine',
      importance: 2,
      text: `The ${r.adherent} name the unseen power that scourges the world their Adversary, and swear to resist it.`,
      x: at?.x,
      y: at?.y,
      refs: [{ type: 'religion', id: r.id }],
    });
    rt.invalidate();
  } else if ((state === 'venerate' && r.divineFavor < 35) || (state === 'devil' && r.divineFavor > -35)) {
    r.ext.favorState = 'none';
    r.ext.watcherIdentified = false;
    r.deities = r.deities.filter((d) => d.domain !== 'watcher');
    rt.invalidate();
  }
}

function holySiteXY(rt: Rt, r: Religion): { x: number; y: number } | null {
  for (const id of r.holySites) {
    const s = rt.world.settlements.get(id);
    if (s) return { x: s.x, y: s.y };
  }
  return null;
}

// ---------------------------------------------------------------------------
// holy sites
// ---------------------------------------------------------------------------

export function addHolySite(rt: Rt, r: Religion, s: Settlement, why: string, importance: 1 | 2 = 1): boolean {
  if (r.holySites.includes(s.id) || r.holySites.length >= MAX_HOLY_SITES) return false;
  r.holySites.push(s.id);
  if (!s.isHolySiteOf) s.isHolySiteOf = [];
  if (!s.isHolySiteOf.includes(r.id)) s.isHolySiteOf.push(r.id);
  requestBuilding(rt, s);
  if (why) {
    rt.ctx.chronicle({
      category: 'religion',
      importance,
      text: `${s.name} becomes a holy site of ${r.name}${why === 'origin' ? '' : ` ${why}`}.`,
      x: s.x,
      y: s.y,
      refs: [
        { type: 'settlement', id: s.id },
        { type: 'religion', id: r.id },
      ],
    });
  }
  return true;
}

export function requestBuilding(rt: Rt, s: Settlement): void {
  if ((s.buildings?.[Structure.HolySite] ?? 0) > 0) return;
  try {
    rt.ctx.api.society.build(s.id, Structure.HolySite);
  } catch {
    /* society module absent */
  }
}

export function removeHolySiteEverywhere(rt: Rt, settlementId: Id): void {
  for (const r of rt.world.religions.values()) {
    const i = r.holySites.indexOf(settlementId);
    if (i >= 0) r.holySites.splice(i, 1);
  }
}

// ---------------------------------------------------------------------------
// statistics
// ---------------------------------------------------------------------------

export function refreshStats(rt: Rt): void {
  const { world } = rt;
  const stats = new Map<Id, FaithStats>();
  const get = (id: Id): FaithStats => {
    let st = stats.get(id);
    if (!st) stats.set(id, (st = { followers: 0, town: 0, cultureW: {}, sites: [], realms: new Set(), persecuted: 0, prosperity: 0 }));
    return st;
  };
  const siteLists = new Map<Id, { s: Settlement; n: number }[]>();
  for (const s of world.settlements.values()) {
    const realm = world.realms.get(s.realmId);
    const stateFaith = realm?.religionId;
    const tol = realm?.tolerance ?? 1;
    const domCulture = dominant(s.cultures);
    for (const k in s.religions) {
      const id = +k;
      const share = s.religions[k];
      if (!(share > 0)) continue;
      const n = s.pop * share;
      const st = get(id);
      st.followers += n;
      if (s.tier >= 2) st.town += n;
      if (domCulture >= 0) st.cultureW[domCulture] = (st.cultureW[domCulture] ?? 0) + n;
      if (realm) st.realms.add(realm.id);
      if (stateFaith !== undefined && stateFaith !== id && tol < 1.5) st.persecuted += n * ((1.5 - tol) / 1.5);
      st.prosperity += n * (s.prosperity ?? 50);
      if (share >= 0.25) {
        let l = siteLists.get(id);
        if (!l) siteLists.set(id, (l = []));
        l.push({ s, n });
      }
    }
  }
  for (const [id, l] of siteLists) {
    l.sort((a, b) => b.n - a.n);
    get(id).sites = l.map((x) => x.s);
  }
  rt.stats = stats;
  for (const r of world.religions.values()) {
    r.followers = Math.round(stats.get(r.id)?.followers ?? 0);
  }
}

export function statsOf(rt: Rt, id: Id): FaithStats {
  return rt.stats.get(id) ?? { followers: 0, town: 0, cultureW: {}, sites: [], realms: new Set(), persecuted: 0, prosperity: 0 };
}

// ---------------------------------------------------------------------------
// organisation
// ---------------------------------------------------------------------------

export function cultureKnowsWriting(rt: Rt, cultureId: Id): boolean {
  const c = rt.world.cultures.get(cultureId);
  if (!c) return false;
  if (c.innovations?.includes('writing')) return true;
  return (c.era ?? 0) >= 2;
}

export function maybeOrganize(rt: Rt, r: Religion): boolean {
  if (r.organized || r.extinctTick !== null) return false;
  const st = statsOf(rt, r.id);
  // organisation is a real threshold: a large urban following, several towns, a temple and writing
  if (st.town < 3500 || st.followers < 9000) return false;
  if (rt.world.tick - r.foundedTick < years(15)) return false;
  let towns = 0;
  for (const s of st.sites) if (s.tier >= 2) towns++;
  if (towns < 3) return false;
  const temple = r.holySites.some((id) => (rt.world.settlements.get(id)?.buildings?.[Structure.HolySite] ?? 0) > 0);
  if (!temple && towns < 5) return false;
  let writing = false;
  for (const k in st.cultureW) {
    if (st.cultureW[k] >= st.followers * 0.25 && cultureKnowsWriting(rt, +k)) {
      writing = true;
      break;
    }
  }
  if (!writing || !rt.ctx.rng.chance(0.02)) return false;
  applyOrganization(rt, r);
  rt.invalidate();
  const at = holySiteXY(rt, r);
  rt.ctx.chronicle({
    category: 'religion',
    importance: 2,
    text: `The teachings of ${r.name} are set down in scripture, and a priesthood takes charge of the faith.`,
    x: at?.x,
    y: at?.y,
    refs: [{ type: 'religion', id: r.id }],
  });
  return true;
}

// ---------------------------------------------------------------------------
// head of faith
// ---------------------------------------------------------------------------

export function ensureHead(rt: Rt, r: Religion): void {
  const { world, ctx } = rt;
  if (r.extinctTick !== null || r.doctrines.headOfFaith === 'none') {
    if (r.doctrines.headOfFaith === 'none') r.headId = null;
    return;
  }
  const cur = r.headId !== null ? world.characters.get(r.headId) : undefined;
  if (cur && isAlive(cur) && cur.religionId === r.id) return;
  r.headId = null;
  if (r.followers <= 0) return;
  let site: Settlement | undefined;
  for (const id of r.holySites) {
    const s = world.settlements.get(id);
    if (s) {
      site = s;
      break;
    }
  }
  if (!site) site = statsOf(rt, r.id).sites[0];
  if (!site) return;
  const cultureId = dominant(site.cultures);
  if (cultureId < 0) return;
  let ch: Character | undefined;
  try {
    ch = ctx.api.characters.createCharacter({
      cultureId,
      religionId: r.id,
      role: 'priest',
      realmId: site.realmId,
      age: ctx.rng.int(38, 66),
      skillBonus: { learning: 3, diplomacy: 2 },
    });
  } catch {
    ch = undefined;
  }
  if (!ch || typeof ch.id !== 'number') return;
  r.headId = ch.id;
  ch.religionId = r.id;
  ch.piety = Math.max(ch.piety ?? 0, 60);
  try {
    ctx.api.characters.addBio(ch.id, `Becomes the head of ${r.name} at ${site.name}.`);
  } catch {
    /* ignore */
  }
  ctx.chronicle({
    category: 'religion',
    importance: 1,
    text: `${ch.name} is raised to lead ${r.name} from ${site.name}.`,
    x: site.x,
    y: site.y,
    refs: [
      { type: 'character', id: ch.id },
      { type: 'religion', id: r.id },
    ],
  });
}

// ---------------------------------------------------------------------------
// schism
// ---------------------------------------------------------------------------

const FIRST_KIND_TEXT: Record<string, string> = {
  monotheism: 'to teach that there is but one god',
  henotheism: 'to raise a single god above the rest',
  dualism: 'to see the world as a contest of two powers',
  philosophy: 'to forsake the gods for a discipline of the mind',
  pantheism: 'to hold the world itself divine',
  mystery_cult: 'to hide its rites from all but the initiated',
};

function isMajor(rt: Rt, r: Religion): boolean {
  const living = rt.livingFaiths().slice().sort((a, b) => b.followers - a.followers);
  return living.indexOf(r) >= 0 && living.indexOf(r) < 3;
}

export function schism(rt: Rt, parentId: Id, settlementId: Id, founderId?: Id): Religion {
  const { world, ctx } = rt;
  const rng = ctx.rng;
  const parent = world.religions.get(parentId);
  const s = world.settlements.get(settlementId);
  const originX = s?.x ?? parent?.originX ?? 0;
  const originY = s?.y ?? parent?.originY ?? 0;
  let cultureId = s ? dominant(s.cultures) : -1;
  if (cultureId < 0 && s) cultureId = world.realms.get(s.realmId)?.cultureId ?? -1;
  if (cultureId < 0) cultureId = world.cultures.keys().next().value ?? -1;

  let founder = founderId !== undefined ? world.characters.get(founderId) : undefined;
  if (!founder) {
    try {
      founder = ctx.api.characters.createCharacter({
        cultureId,
        religionId: parentId,
        role: 'prophet',
        realmId: s?.realmId ?? null,
        age: rng.int(26, 55),
        skillBonus: { learning: 3, diplomacy: 3 },
      });
    } catch {
      founder = undefined;
    }
    if (founder && typeof founder.id !== 'number') founder = undefined;
  }
  let reason: BreakReason = rng.weighted<BreakReason>(['heresy', 'schism'], [3, 2]) ?? 'schism';
  if (founder?.rulerOf !== null && founder?.rulerOf !== undefined) reason = 'reformation';

  const child = createReligion(rt, {
    cultureId,
    originX,
    originY,
    parentId: parent ? parentId : undefined,
    founderId: founder?.id,
    reason,
    placeName: s?.name,
  });
  child.ext.lineage = child.ext.lineage ?? { parentId, rootId: parentId, generation: 1, reason, changes: [] };
  if (founder) {
    convertCharacter(rt, founder.id, child.id);
    founder.piety = Math.max(founder.piety ?? 0, 80);
    try {
      ctx.api.characters.addBio(founder.id, `Founds ${child.name}${parent ? `, breaking from ${parent.name}` : ''}.`);
    } catch {
      /* ignore */
    }
  }
  if (s) {
    // holy site of the new faith, strong local conversion
    addHolySite(rt, child, s, '', 1);
    convertSettlement(rt, s.id, child.id, rng.range(0.45, 0.65));
    for (const o of world.settlements.values()) {
      if (o.id === s.id) continue;
      const d = dist(o.x, o.y, s.x, s.y);
      if (d > 22 || (o.religions[parentId] ?? 0) < 0.3) continue;
      convertSettlement(rt, o.id, child.id, rng.range(0.1, 0.3) * (1 - d / 26));
    }
    // a reforming ruler drags his realm with him
    if (reason === 'reformation' && founder?.rulerOf != null) {
      const realm = world.realms.get(founder.rulerOf);
      if (realm) {
        for (const sid of realm.settlementIds) {
          if (sid !== s.id) convertSettlement(rt, sid, child.id, rng.range(0.2, 0.4));
        }
      }
    }
  }
  const state = rt.state();
  state.lastSchismTick = world.tick;
  state.schismLog = [...(state.schismLog ?? []).filter((t) => world.tick - t < years(10)), world.tick];
  let oldNote = '';
  const parentName = parent?.name ?? '';
  if (parent) {
    parent.ext.lastBreakTick = world.tick;
    parent.fervor = clamp(parent.fervor + 3, 0, 100); // the orthodox rally
    // the loyalists of a reformed faith come to be called Old Believers
    if (reason === 'reformation' && !parent.ext.formerName && rng.chance(0.55)) {
      const nm = oldBelieversName(rng, parent, (parent.ext.stem as string | undefined) ?? parent.adherent, takenNames(world.religions.values()));
      if (nm) {
        parent.ext.formerName = parent.name;
        parent.name = nm.name;
        parent.adherent = nm.adherent;
        oldNote = ` Those who keep the old rites are now known as ${nm.name}.`;
      }
    }
  }
  const fname = founder?.name ?? 'A prophet';
  const where = s ? ` in ${s.name}` : '';
  let text = !parent
    ? `${child.name} is founded${where}.`
    : reason === 'heresy'
      ? `${fname} preaches heresy${where}: ${child.name} breaks from ${parentName}.`
      : reason === 'reformation'
        ? `${fname} reforms ${parentName} into ${child.name}${where}.`
        : `${child.name} splits from ${parentName}${where}.`;
  text += oldNote;
  let importance: 2 | 3 = parent && isMajor(rt, parent) ? 3 : 2;
  if (child.ext.firstOfKind) {
    importance = 3;
    text += ` It is the first faith in the world ${FIRST_KIND_TEXT[child.kind] ?? 'of its kind'}.`;
  }
  ctx.chronicle({
    category: 'religion',
    importance,
    text,
    x: originX,
    y: originY,
    refs: [
      { type: 'religion', id: child.id },
      ...(parent ? [{ type: 'religion' as const, id: parent.id }] : []),
      ...(s ? [{ type: 'settlement' as const, id: s.id }] : []),
    ],
  });
  return child;
}

// ---------------------------------------------------------------------------
// slow doctrinal evolution of an established faith
// ---------------------------------------------------------------------------

export function maybeEvolve(rt: Rt, r: Religion): boolean {
  const { world, ctx } = rt;
  if (r.extinctTick !== null || !r.organized) return false;
  const st = statsOf(rt, r.id);
  if (st.followers < 5000 || world.tick - r.foundedTick < years(60)) return false;
  if (world.tick - ((r.ext.lastEvolveTick as number | undefined) ?? r.foundedTick) < years(80)) return false;
  let era = 0;
  let best = 0;
  for (const k in st.cultureW) {
    if (st.cultureW[k] > best) {
      best = st.cultureW[k];
      era = world.cultures.get(+k)?.era ?? 0;
    }
  }
  if (era < 1 || !ctx.rng.chance(0.04 * Math.min(era, 5))) return false;
  const seen = kindsSeen(rt);
  const res = evolveInPlace(rt, r, era);
  if (!res) return false;
  r.ext.lastEvolveTick = world.tick;
  rt.invalidate();
  const first = !seen.has(r.kind) && FIRST_KINDS.includes(r.kind);
  if (first) rt.state().kindsSeen = [...seen, r.kind];
  const at = holySiteXY(rt, r);
  ctx.chronicle({
    category: 'religion',
    importance: first ? 3 : 2,
    text: `${r.name} changes its teaching: it ${res.text.charAt(0).toLowerCase()}${res.text.slice(1)}.${first ? ` It is the first faith in the world ${FIRST_KIND_TEXT[r.kind] ?? 'of its kind'}.` : ''}`,
    x: at?.x,
    y: at?.y,
    refs: [{ type: 'religion', id: r.id }],
  });
  return true;
}

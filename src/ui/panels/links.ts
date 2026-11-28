// Entity references: names, art lookups, summaries and the clickable .ws-link chip used everywhere.

import { RANK_NAMES, TIER_NAMES } from '../../core/constants';
import type { Character, Culture, Dynasty, EntityRef, Id, Realm, Religion } from '../../core/types';
import { ageOf, dominant, formatDate, hexCss, isAlive, yearOf } from '../../core/util';
import { h } from '../dom';
import { bannerIconUrl, bannerUrl, shieldIconUrl, shieldUrl } from './art/heraldry';
import { portraitUrl } from './art/portrait';
import { armyIconUrl, dotIconUrl, emblemUrl, settlementIconUrl, symbolUrl, warIconUrl } from './art/symbols';
import { Env, fmtSpan, nice, safe } from './core';
import { fmt } from '../dom';
import { recall, sideMen, sideStart } from '../battleinfo';

// ---------------------------------------------------------------------------
// art lookups
// ---------------------------------------------------------------------------

export function realmOf(env: Env, id: Id | null | undefined): Realm | undefined {
  return id === null || id === undefined ? undefined : env.world.realms.get(id);
}

export function heraldrySeedOfRealm(env: Env, r: Realm): number {
  const ruler = r.rulerId !== null ? env.world.characters.get(r.rulerId) : undefined;
  const dyn = ruler?.dynastyId !== null && ruler?.dynastyId !== undefined ? env.world.dynasties.get(ruler.dynastyId) : undefined;
  return dyn ? dyn.heraldrySeed : r.id * 977 + 13;
}

export function portraitSrc(env: Env, c: Character): string {
  const w = env.world;
  const cul = w.cultures.get(c.cultureId);
  const realm = c.realmId !== null ? w.realms.get(c.realmId) : undefined;
  const ruled = c.rulerOf !== null ? w.realms.get(c.rulerOf) : undefined;
  const rel = w.religions.get(c.religionId);
  return portraitUrl({
    seed: c.portraitSeed,
    sex: c.sex,
    age: ageOf(w, c),
    skin: cul?.skinTone ?? 0.4,
    hair: cul?.hairTone ?? 1,
    color: (ruled ?? realm)?.color ?? 0x5b6478,
    role: c.rulerOf !== null && c.role !== 'ruler' ? 'ruler' : c.role,
    rank: (ruled ?? realm)?.rank ?? 1,
    traits: c.traits,
    dead: c.deathTick !== null,
    faith: rel?.color,
  });
}

export const armsSrc = (d: Dynasty): string => shieldUrl(d.heraldrySeed);
export const armsIconSrc = (d: Dynasty): string => shieldIconUrl(d.heraldrySeed);
export const bannerSrc = (env: Env, r: Realm): string => bannerUrl(r.color, heraldrySeedOfRealm(env, r), r.rank);
export const bannerIconSrc = (env: Env, r: Realm): string => bannerIconUrl(r.color, heraldrySeedOfRealm(env, r));
export const symbolSrc = (rel: Religion): string => symbolUrl(rel.kind, rel.symbolSeed, rel.color);
export const emblemSrc = (c: Culture): string => emblemUrl(c.id * 31 + c.heritageId, c.color);

export function pixelImg(src: string, w: number, h_: number, cls = ''): HTMLImageElement {
  const img = h('img', { class: `ws-pixel ${cls}`.trim(), attrs: { src, width: String(w), height: String(h_), draggable: 'false', alt: '' } });
  return img;
}

// ---------------------------------------------------------------------------
// names
// ---------------------------------------------------------------------------

export function characterName(env: Env, id: Id): string {
  const c = env.world.characters.get(id);
  if (!c) return 'Unknown';
  return safe(() => env.api.characters.fullName(id), '') || `${c.name}${c.epithet ? ' ' + c.epithet : ''}`;
}
export function realmName(env: Env, id: Id): string {
  const r = env.world.realms.get(id);
  if (!r) return 'Unknown realm';
  return safe(() => env.api.politics.fullName(id), '') || r.name || 'Nameless realm';
}

export function refName(env: Env, ref: EntityRef): string {
  const w = env.world;
  switch (ref.type) {
    case 'character':
      return w.characters.has(ref.id) ? characterName(env, ref.id) : 'Unknown person';
    case 'realm':
      return w.realms.has(ref.id) ? realmName(env, ref.id) : 'Lost realm';
    case 'settlement':
      return w.settlements.get(ref.id)?.name ?? 'Lost settlement';
    case 'dynasty': {
      const d = w.dynasties.get(ref.id);
      return d ? `House ${d.name}` : 'Unknown house';
    }
    case 'culture':
      return w.cultures.get(ref.id)?.name ?? 'Unknown culture';
    case 'religion':
      return w.religions.get(ref.id)?.name ?? 'Unknown faith';
    case 'war':
      return w.wars.get(ref.id)?.name ?? 'Forgotten war';
    case 'army':
      return w.armies.get(ref.id)?.name ?? 'Disbanded army';
    case 'unit': {
      const u = w.units.get(ref.id);
      return u ? nice(u.kind) : 'Vanished party';
    }
    case 'battle':
      return w.battles.get(ref.id)?.name ?? recall(w, ref.id)?.name ?? 'Past battle';
  }
  return '?';
}

export function refExists(env: Env, ref: EntityRef): boolean {
  const w = env.world;
  switch (ref.type) {
    case 'character': return w.characters.has(ref.id);
    case 'realm': return w.realms.has(ref.id);
    case 'settlement': return w.settlements.has(ref.id);
    case 'dynasty': return w.dynasties.has(ref.id);
    case 'culture': return w.cultures.has(ref.id);
    case 'religion': return w.religions.has(ref.id);
    case 'war': return w.wars.has(ref.id);
    case 'army': return w.armies.has(ref.id);
    case 'unit': return w.units.has(ref.id);
    case 'battle': return w.battles.has(ref.id);
  }
  return false;
}

/** Small icon url + native size for a ref (null if it has none). Sizes are native pixels; CSS scales them. */
export function refIcon(env: Env, ref: EntityRef): { src: string; w: number; h: number } | null {
  const w = env.world;
  switch (ref.type) {
    case 'character': {
      const c = w.characters.get(ref.id);
      return c ? { src: portraitSrc(env, c), w: 16, h: 16 } : null;
    }
    case 'realm': {
      const r = w.realms.get(ref.id);
      return r ? { src: bannerIconSrc(env, r), w: 14, h: 16 } : null;
    }
    case 'settlement': {
      const s = w.settlements.get(ref.id);
      const r = s ? w.realms.get(s.realmId) : undefined;
      return s ? { src: settlementIconUrl(s.tier, r?.color ?? 0x888888), w: 16, h: 14 } : null;
    }
    case 'dynasty': {
      const d = w.dynasties.get(ref.id);
      return d ? { src: armsIconSrc(d), w: 14, h: 16 } : null;
    }
    case 'culture': {
      const c = w.cultures.get(ref.id);
      return c ? { src: emblemSrc(c), w: 14, h: 14 } : null;
    }
    case 'religion': {
      const r = w.religions.get(ref.id);
      return r ? { src: symbolSrc(r), w: 16, h: 16 } : null;
    }
    case 'war':
      return { src: warIconUrl(), w: 14, h: 14 };
    case 'army': {
      const a = w.armies.get(ref.id);
      const r = a ? w.realms.get(a.realmId) : undefined;
      return a ? { src: armyIconUrl(r?.color ?? 0x888888), w: 14, h: 14 } : null;
    }
    case 'unit':
      return { src: dotIconUrl(0xcfcab8), w: 10, h: 10 };
    case 'battle':
      return { src: warIconUrl(), w: 14, h: 14 };
  }
  return null;
}

export const CATEGORY_COLORS: Record<string, string> = {
  war: '#d9573f',
  politics: '#7fa8e8',
  religion: '#c69cf0',
  culture: '#f0a35a',
  character: '#e8c170',
  settlement: '#8ad08a',
  disaster: '#e0804f',
  divine: '#8fd3ff',
  discovery: '#7fd6c8',
};
export const CATEGORY_ICONS: Record<string, string> = {
  war: '⚔',
  politics: '♛',
  religion: '☥',
  culture: '❖',
  character: '☺',
  settlement: '⌂',
  disaster: '☄',
  divine: '✦',
  discovery: '✧',
};

// ---------------------------------------------------------------------------
// summaries (tooltips)
// ---------------------------------------------------------------------------

export function refSummary(env: Env, ref: EntityRef): string {
  const w = env.world;
  const a = env.api;
  switch (ref.type) {
    case 'character': {
      const c = w.characters.get(ref.id);
      if (!c) return 'Unknown person';
      const age = ageOf(w, c);
      const status = c.deathTick !== null ? `died aged ${age}` : `age ${age}`;
      const place = c.rulerOf !== null ? `ruler of ${realmName(env, c.rulerOf)}` : c.realmId !== null ? `${nice(c.role)} at ${realmName(env, c.realmId)}` : nice(c.role);
      const dyn = c.dynastyId !== null ? w.dynasties.get(c.dynastyId) : undefined;
      return `${characterName(env, c.id)}\n${status}, ${place}${dyn ? ' - House ' + dyn.name : ''}`;
    }
    case 'realm': {
      const r = w.realms.get(ref.id);
      if (!r) return 'Lost realm';
      const ruler = r.rulerId !== null ? characterName(env, r.rulerId) : 'no ruler';
      const state = r.destroyedTick !== null ? `Dissolved in Year ${yearOf(r.destroyedTick)}` : `${r.settlementIds.length} settlements, ${RANK_NAMES[r.rank] ?? ''}`;
      return `${realmName(env, r.id)}\n${state}; ${ruler}`;
    }
    case 'settlement': {
      const s = w.settlements.get(ref.id);
      if (!s) return 'Lost settlement';
      return `${s.name} (${TIER_NAMES[s.tier] ?? ''})\nPop ${fmt(s.pop)} - ${realmName(env, s.realmId)}`;
    }
    case 'dynasty': {
      const d = w.dynasties.get(ref.id);
      if (!d) return 'Unknown house';
      const living = d.memberIds.filter((id) => isAlive(w.characters.get(id))).length;
      return `House ${d.name}\n${living} living members, renown ${Math.round(d.renown)}`;
    }
    case 'culture': {
      const c = w.cultures.get(ref.id);
      if (!c) return 'Unknown culture';
      return `${c.name}\n${safe(() => a.culture.eraName(c.era), '')} - pop ${fmt(c.population)}${c.extinctTick !== null ? ' (extinct)' : ''}`;
    }
    case 'religion': {
      const r = w.religions.get(ref.id);
      if (!r) return 'Unknown faith';
      return `${r.name}\n${nice(r.kind)} - ${fmt(r.followers)} ${r.adherent}${r.extinctTick !== null ? ' (extinct)' : ''}`;
    }
    case 'war': {
      const wr = w.wars.get(ref.id);
      if (!wr) return 'Forgotten war';
      const when = wr.endTick === null ? `ongoing for ${fmtSpan(w.tick - wr.startTick)}` : `ended Year ${yearOf(wr.endTick)}`;
      return `${wr.name}\n${realmName(env, wr.attackerId)} vs ${realmName(env, wr.defenderId)}, ${when}`;
    }
    case 'army': {
      const ar = w.armies.get(ref.id);
      if (!ar) return 'Disbanded army';
      return `${ar.name}\n${fmt(ar.soldiers)} soldiers of ${realmName(env, ar.realmId)}, ${ar.state}`;
    }
    case 'unit': {
      const u = w.units.get(ref.id);
      if (!u) return 'Vanished party';
      return `${nice(u.kind)} party\n${fmt(u.count)} souls`;
    }
    case 'battle': {
      const b = w.battles.get(ref.id);
      if (!b) return recall(w, ref.id)?.name ?? 'A battle long over';
      const state = b.endTick === null ? `day ${Math.max(1, Math.floor(w.tick - b.startTick) + 1)}` : 'ended';
      return `${b.name} (${state})\n${realmName(env, b.sides[0].realmId)}: ${fmt(sideMen(b, 0))} of ${fmt(sideStart(b, 0))}\n${realmName(env, b.sides[1].realmId)}: ${fmt(sideMen(b, 1))} of ${fmt(sideStart(b, 1))}`;
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// the link element
// ---------------------------------------------------------------------------

export interface LinkOpts {
  text?: string;
  noIcon?: boolean;
  focus?: boolean;
  cls?: string;
}

export function link(env: Env, ref: EntityRef, opts: LinkOpts = {}): HTMLElement {
  const exists = refExists(env, ref);
  const name = opts.text ?? safe(() => refName(env, ref), '?');
  const children: (Node | string)[] = [];
  if (!opts.noIcon) {
    const ic = safe(() => refIcon(env, ref), null);
    if (ic) children.push(pixelImg(ic.src, ic.w, ic.h, 'wp-link-ico'));
  }
  children.push(h('span', { class: 'wp-link-txt', text: name }));
  const el = h('span', { class: `ws-link wp-link${exists ? '' : ' is-gone'} ${opts.cls ?? ''}`.trim(), attrs: { 'data-ref': `${ref.type}:${ref.id}` } }, ...children);
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    env.shell.select({ type: 'entity', ref }, { focus: opts.focus ?? true });
  });
  env.shell.tooltip(el, () => safe(() => refSummary(env, ref), name));
  return el;
}

/** A row of links separated by commas/spaces; shows "none" if empty. */
export function linkList(env: Env, refs: EntityRef[], max = 12, empty = 'none'): HTMLElement {
  if (!refs.length) return h('span', { class: 'ws-dim', text: empty });
  const wrap = h('span', { class: 'wp-linklist' });
  refs.slice(0, max).forEach((r) => wrap.appendChild(link(env, r)));
  if (refs.length > max) wrap.appendChild(h('span', { class: 'ws-dim', text: `+${refs.length - max} more` }));
  return wrap;
}

/** The last chronicle line mentioning an entity (for tombstones). */
export function lastMention(env: Env, ref: EntityRef): { tick: number; text: string } | null {
  const list = env.world.chronicle;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (e.refs?.some((r) => r.type === ref.type && r.id === ref.id)) return { tick: e.tick, text: e.text };
  }
  return null;
}

export function dateLine(tick: number): string {
  return formatDate(tick);
}

export const colorCss = hexCss;
export { dominant };

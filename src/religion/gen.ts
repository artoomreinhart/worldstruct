// Procedural generation of faiths: root faiths from a culture and its land, child faiths (schisms,
// heresies, reformations) from a parent.

import type { CreateReligionOpts } from '../core/api';
import { Biome, MOUNTAIN_LEVEL } from '../core/constants';
import type { Rng } from '../core/rng';
import type { Culture, CultureValues, Deity, Doctrines, Id, Religion, ReligionKind, Sex } from '../core/types';
import { clamp, hsl, yearOf } from '../core/util';
import {
  CHIEF_DOMAINS,
  DOMAIN_SEX,
  EPITHETS,
  NUMBER_WORDS,
  TENETS,
  TENET_BY_ID,
  epithetSex,
  tenetsConflict,
  type Env,
  type GenCtx,
  type TenetFlavor,
} from './data';
import { buildName, cap, demonym, takenNames } from './naming';
import type { Rt } from './runtime';

export type BreakReason = 'schism' | 'heresy' | 'reformation';

const ZERO_VALUES: CultureValues = {
  militarism: 0, piety: 0, tradition: 0, collectivism: 0, hierarchy: 0, xenophobia: 0, mercantilism: 0,
};

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

function fallbackWord(rng: Rng): string {
  const C = ['k', 'z', 'r', 'v', 'm', 'th', 'sh', 'l', 'n', 'd', 'b', 's'];
  const V = ['a', 'e', 'i', 'o', 'u', 'ar', 'en'];
  const n = rng.int(2, 3);
  let s = '';
  for (let i = 0; i < n; i++) s += rng.pick(C) + rng.pick(V);
  return cap(s);
}

function cname(rt: Rt, cultureId: Id, kind: 'deity' | 'word' | 'place'): string {
  let n: unknown;
  try {
    n = rt.ctx.api.culture.name(cultureId, kind);
  } catch {
    n = undefined;
  }
  return typeof n === 'string' && n.trim() ? n.trim() : fallbackWord(rt.ctx.rng);
}

function personName(rt: Rt, cultureId: Id, sex: Sex): string {
  let n: unknown;
  try {
    n = rt.ctx.api.culture.personName(cultureId, sex);
  } catch {
    n = undefined;
  }
  return typeof n === 'string' && n.trim() ? n.trim() : fallbackWord(rt.ctx.rng);
}

function hueOf(color: number): number {
  const r = ((color >> 16) & 255) / 255;
  const g = ((color >> 8) & 255) / 255;
  const b = (color & 255) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  if (d === 0) return 0;
  let h: number;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function pickMany<T>(rng: Rng, items: readonly T[], weight: (t: T) => number, n: number, ok?: (chosen: T[], t: T) => boolean): T[] {
  const pool = items.slice();
  const out: T[] = [];
  while (out.length < n && pool.length) {
    const ws = pool.map((t) => (ok && !ok(out, t) ? 0 : weight(t)));
    const pick = rng.weighted(pool, ws);
    if (pick === undefined) break;
    out.push(pick);
    pool.splice(pool.indexOf(pick), 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// environment
// ---------------------------------------------------------------------------

export function sampleEnv(rt: Rt, x: number, y: number, radius = 9): Env {
  const w = rt.world;
  let n = 0;
  const c = { water: 0, mountain: 0, farm: 0, forest: 0, desert: 0, river: 0, cold: 0, steppe: 0, volcanic: 0 };
  for (let yy = Math.max(0, y - radius); yy <= Math.min(w.height_ - 1, y + radius); yy++) {
    for (let xx = Math.max(0, x - radius); xx <= Math.min(w.width - 1, x + radius); xx++) {
      const dx = xx - x;
      const dy = yy - y;
      if (dx * dx + dy * dy > radius * radius) continue;
      const i = yy * w.width + xx;
      n++;
      const b = w.biome[i];
      if (b <= Biome.Lake) c.water++;
      if (b === Biome.Mountain || w.height[i] >= MOUNTAIN_LEVEL) c.mountain++;
      if (w.fertility[i] > 140 && b > Biome.Beach) c.farm++;
      if (b === Biome.Forest || b === Biome.Rainforest || b === Biome.Taiga || w.flora[i] >= 2) c.forest++;
      if (b === Biome.Desert || b === Biome.Savanna) c.desert++;
      if (w.river[i] > 0) c.river++;
      if (b === Biome.Tundra || b === Biome.Ice || b === Biome.Taiga) c.cold++;
      if (b === Biome.Steppe) c.steppe++;
      if (b === Biome.Wasteland) c.volcanic++;
    }
  }
  const d = Math.max(1, n);
  return {
    water: c.water / d, mountain: c.mountain / d, farm: c.farm / d, forest: c.forest / d, desert: c.desert / d,
    river: c.river / d, cold: c.cold / d, steppe: c.steppe / d, volcanic: c.volcanic / d,
  };
}

function domainWeight(d: string, env: Env, v: CultureValues, ethos: string | undefined): number {
  const pos = (n: number) => (n > 0 ? n : 0);
  switch (d) {
    case 'sea': return 0.3 + 6 * env.water;
    case 'river': return 0.4 + 8 * env.river + 2 * env.farm;
    case 'storm': return 0.6 + 3 * env.mountain + 2 * env.water;
    case 'mountain': return 0.2 + 8 * env.mountain;
    case 'harvest': return 0.5 + 4 * env.farm;
    case 'sun': return 0.9 + 3 * env.desert + 1.5 * env.farm;
    case 'hunt': return 0.5 + 3 * env.forest + 2 * env.steppe;
    case 'forest': return 0.2 + 6 * env.forest;
    case 'moon': return 0.9 + 2 * env.forest;
    case 'death': return 0.8;
    case 'war': return 0.7 + 2 * pos(v.militarism) + (ethos === 'warlike' ? 1.5 : 0);
    case 'wisdom': return 0.6 + (ethos === 'scholarly' ? 2 : 0);
    case 'love': return 0.7;
    case 'trickery': return 0.5 + (ethos === 'mercantile' ? 1.2 : 0);
    case 'fire': return 0.5 + 2 * (env.desert + env.mountain + env.volcanic * 3);
    case 'craft': return 0.5 + (ethos === 'mercantile' ? 1.5 : 0) + pos(v.mercantilism);
    case 'earth': return 0.5 + 2 * env.farm;
    case 'healing': return 0.4;
    case 'fate': return 0.4;
    case 'wind': return 0.3 + 2 * env.steppe + env.water;
    case 'beasts': return 0.3 + 2 * env.steppe + env.forest;
    case 'night': return 0.3 + env.cold;
    case 'sky': return 0.3;
    default: return 0.3;
  }
}

const ALL_DOMAINS = [
  'sun', 'moon', 'sea', 'storm', 'mountain', 'harvest', 'river', 'hunt', 'forest', 'death', 'war', 'wisdom', 'love',
  'trickery', 'fire', 'craft', 'earth', 'healing', 'fate', 'wind', 'beasts', 'night', 'sky',
];

// ---------------------------------------------------------------------------
// deities
// ---------------------------------------------------------------------------

function makeDeity(rt: Rt, cultureId: Id, domain: string, used: Set<string>, usedEp: Set<string>): Deity {
  const rng = rt.ctx.rng;
  const lean = DOMAIN_SEX[domain] ?? 0;
  const pm = 0.5 + 0.35 * lean;
  const sex: Sex = rng.chance(pm) ? 'm' : 'f';
  let name = '';
  for (let tries = 0; tries < 6; tries++) {
    name = cname(rt, cultureId, 'deity');
    if (!used.has(name.toLowerCase())) break;
  }
  if (used.has(name.toLowerCase())) name += rng.pick(['a', 'u', 'ei', 'on']);
  used.add(name.toLowerCase());
  const list = EPITHETS[domain] ?? EPITHETS.sky;
  let cands = list.filter((e) => !usedEp.has(e) && (epithetSex(e) === 'n' || epithetSex(e) === sex));
  if (!cands.length) cands = list.filter((e) => !usedEp.has(e));
  if (!cands.length) cands = list;
  const epithet = rng.pick(cands);
  usedEp.add(epithet);
  // a deity whose only fitting epithets are sex-bound takes that sex
  const es = epithetSex(epithet);
  return { name, domain, sex: es === 'n' ? sex : es, epithet };
}

function pickDomains(rt: Rt, n: number, env: Env, v: CultureValues, ethos: string | undefined, exclude: string[] = []): string[] {
  return pickMany(rt.ctx.rng, ALL_DOMAINS.filter((d) => !exclude.includes(d)), (d) => domainWeight(d, env, v, ethos), n);
}

function chiefIndex(rng: Rng, deities: Deity[]): number {
  if (!deities.length) return -1;
  const ws = deities.map((d) => CHIEF_DOMAINS[d.domain] ?? 0.4);
  const pick = rng.weighted(deities.map((_, i) => i), ws);
  return pick ?? 0;
}

function moveChiefFirst(rng: Rng, deities: Deity[]): void {
  const i = chiefIndex(rng, deities);
  if (i > 0) deities.unshift(...deities.splice(i, 1));
}

function generateDeities(rt: Rt, cultureId: Id, kind: ReligionKind, env: Env, v: CultureValues, ethos: string | undefined): Deity[] {
  const rng = rt.ctx.rng;
  const used = new Set<string>();
  const usedEp = new Set<string>();
  const mk = (domains: string[]) => domains.map((d) => makeDeity(rt, cultureId, d, used, usedEp));
  switch (kind) {
    case 'animism': {
      if (rng.chance(0.6)) return [];
      const doms = pickMany(rng, ['forest', 'mountain', 'river', 'sea', 'beasts', 'earth', 'wind', 'storm'], (d) => domainWeight(d, env, v, ethos), rng.int(1, 2));
      return mk(doms);
    }
    case 'ancestor_worship':
      return rng.chance(0.75) ? [] : mk(['ancestors']);
    case 'polytheism': {
      const n = rng.weighted([3, 4, 5, 6, 7, 8], [3, 4, 4, 3, 2, 1]) ?? 4;
      const d = mk(pickDomains(rt, n, env, v, ethos));
      moveChiefFirst(rng, d);
      return d;
    }
    case 'henotheism': {
      const d = mk(pickDomains(rt, rng.int(3, 5), env, v, ethos));
      moveChiefFirst(rng, d);
      return d;
    }
    case 'monotheism': {
      const dom = rng.weighted(Object.keys(CHIEF_DOMAINS), Object.values(CHIEF_DOMAINS)) ?? 'sky';
      const d = mk([dom]);
      d[0].epithet = oneOf(d[0].epithet);
      return d;
    }
    case 'dualism': {
      const light = rng.weighted(['sun', 'sky', 'wisdom', 'harvest', 'love'], [3, 2, 2, 1.5, 1]) ?? 'sun';
      const dark = rng.weighted(['death', 'night', 'trickery', 'fire', 'storm'], [3, 2, 1.5, 1, 1]) ?? 'death';
      return mk([light, dark]);
    }
    case 'mystery_cult':
      return mk(pickMany(rng, ['death', 'moon', 'love', 'earth', 'fate', 'night', 'wisdom', 'fire'], () => 1, rng.int(1, 3)));
    default:
      return [];
  }
}

const oneOf = (epithet: string): string => `the One, ${epithet.replace(/^the /i, '')}`;

// ---------------------------------------------------------------------------
// tenets
// ---------------------------------------------------------------------------

function genCtx(kind: ReligionKind, culture: Culture | undefined, env: Env, deities: Deity[], organized: boolean): GenCtx {
  return {
    kind,
    ethos: culture?.ethos,
    v: culture?.values ?? ZERO_VALUES,
    env,
    doms: new Set(deities.map((d) => d.domain)),
    era: culture?.era ?? 0,
    organized,
  };
}

function chooseTenets(rt: Rt, g: GenCtx, n: number, existing: string[] = [], flavorBoost?: (f: TenetFlavor) => number): string[] {
  const rng = rt.ctx.rng;
  const chosen = existing.slice();
  const pool = TENETS.filter((t) => !chosen.includes(t.id));
  const picked = pickMany(
    rng,
    pool,
    (t) => t.weight(g) * (flavorBoost ? flavorBoost(t.flavor) : 1),
    n,
    (sel, t) => ![...chosen, ...sel.map((s) => s.id)].some((o) => tenetsConflict(o, t.id)),
  );
  return picked.map((t) => t.id);
}

// ---------------------------------------------------------------------------
// doctrines
// ---------------------------------------------------------------------------

function rootDoctrines(rt: Rt, kind: ReligionKind, tenets: string[], g: GenCtx, culture: Culture | undefined, organized: boolean): Doctrines {
  const rng = rt.ctx.rng;
  const v = g.v;
  let clergy: Doctrines['clergy'] = 'shamans';
  if (kind === 'animism' || kind === 'ancestor_worship') clergy = rng.chance(0.8) ? 'shamans' : 'none';
  else if (kind === 'philosophy') clergy = rng.chance(0.5) ? 'monastic' : 'none';
  else if (kind === 'polytheism' || kind === 'monotheism' || kind === 'henotheism') clergy = organized || rng.chance(0.45) ? 'priesthood' : 'shamans';
  if (tenets.includes('monasticism') && organized) clergy = 'monastic';
  const head: Doctrines['headOfFaith'] = organized
    ? tenets.includes('sacred_kingship') && rng.chance(0.5) ? 'temporal' : rng.chance(0.55) ? 'spiritual' : 'none'
    : 'none';
  let proselytism = 0;
  if (kind === 'monotheism') proselytism = rng.chance(0.4) ? 2 : 1;
  else if (kind === 'henotheism' || kind === 'philosophy') proselytism = rng.chance(0.35) ? 1 : 0;
  if (tenets.includes('proselytizers')) proselytism = Math.min(2, proselytism + 1);
  let pluralism = Math.round(0.75 - v.xenophobia * 0.9 + rng.range(-0.75, 0.75));
  if (kind === 'animism') pluralism += rng.chance(0.5) ? 1 : 0;
  if (kind === 'monotheism') pluralism -= 1;
  if (tenets.includes('syncretism') || tenets.includes('tolerance_of_strangers')) pluralism += 1;
  if (tenets.includes('purity_laws') || tenets.includes('holy_warriors')) pluralism -= 1;
  pluralism = clamp(pluralism, 0, 2);
  const hwBase: Partial<Record<ReligionKind, number>> = { monotheism: 0.38, henotheism: 0.36, dualism: 0.36, polytheism: 0.18, mystery_cult: 0.06, ancestor_worship: 0.06 };
  const hwP = Math.min(0.75, (hwBase[kind] ?? 0.04) * (1 + 1.5 * Math.max(0, v.militarism)) + (g.ethos === 'warlike' ? 0.15 : 0) + (proselytism >= 2 ? 0.15 : 0));
  const holyWar = !tenets.includes('pacifism') && (tenets.includes('holy_warriors') || rng.chance(hwP));
  const marriage: Doctrines['marriage'] = rng.chance(0.2 + 0.25 * Math.max(0, v.hierarchy)) ? (rng.chance(0.6) ? 'polygamy' : 'concubinage') : 'monogamy';
  let gender: Doctrines['gender'] = 'any_clergy';
  if (culture?.genderLaw === 'male_only') gender = 'male_clergy';
  else if (culture?.genderLaw === 'female_only') gender = 'female_clergy';
  else if (culture?.genderLaw === 'male_preference' && rng.chance(0.4)) gender = 'male_clergy';
  else if (culture?.genderLaw === 'female_preference' && rng.chance(0.4)) gender = 'female_clergy';
  let afterlife: Doctrines['afterlife'];
  switch (kind) {
    case 'ancestor_worship': afterlife = 'ancestors'; break;
    case 'animism': afterlife = rng.weighted(['ancestors', 'reincarnation', 'underworld'], [4, 3, 2])!; break;
    case 'monotheism': afterlife = rng.weighted(['paradise', 'reincarnation', 'underworld'], [6, 1, 2])!; break;
    case 'philosophy': afterlife = rng.weighted(['reincarnation', 'oblivion'], [3, 2])!; break;
    case 'dualism': afterlife = rng.weighted(['paradise', 'underworld'], [3, 2])!; break;
    default: afterlife = rng.weighted(['underworld', 'paradise', 'ancestors', 'reincarnation'], [5, 3, 2, 1.5])!;
  }
  let sacrifice: Doctrines['sacrifice'];
  if (kind === 'philosophy' || kind === 'pantheism') sacrifice = 'none';
  else if (tenets.includes('ritual_sacrifice')) sacrifice = rng.chance(0.4) ? 'human' : 'animal';
  else sacrifice = rng.weighted(['offerings', 'animal', 'none'], [6, 3, 1])!;
  return { clergy, headOfFaith: head, proselytism, pluralism, holyWar, marriage, gender, afterlife, sacrifice };
}

/** Upgrade a folk faith's doctrines to an organized church. Idempotent. */
export function applyOrganization(rt: Rt, r: Religion): void {
  const rng = rt.ctx.rng;
  const d = r.doctrines;
  if (d.clergy === 'none' || d.clergy === 'shamans') d.clergy = r.tenets.includes('monasticism') || r.kind === 'philosophy' ? 'monastic' : 'priesthood';
  if (d.headOfFaith === 'none' && r.kind !== 'animism' && r.kind !== 'pantheism') {
    const p = r.kind === 'monotheism' || r.kind === 'henotheism' ? 0.75 : 0.45;
    if (rng.chance(p)) d.headOfFaith = r.tenets.includes('sacred_kingship') && rng.chance(0.4) ? 'temporal' : 'spiritual';
  }
  if (d.proselytism < 1 && rng.chance(0.35)) d.proselytism = 1;
  if (!d.holyWar && d.pluralism <= 1 && d.proselytism >= 1 && !r.tenets.includes('pacifism') && rng.chance(d.pluralism === 0 ? 0.4 : 0.2)) d.holyWar = true;
  if (!r.tenets.includes('sacred_scripture') && r.tenets.length < 5 && !r.tenets.some((t) => tenetsConflict(t, 'sacred_scripture'))) {
    r.tenets.push('sacred_scripture');
  }
  r.organized = true;
}

// ---------------------------------------------------------------------------
// colour
// ---------------------------------------------------------------------------

function pickHue(rt: Rt): number {
  const rng = rt.ctx.rng;
  const hues: number[] = [];
  for (const r of rt.world.religions.values()) if (r.extinctTick === null) hues.push((r.ext?.hue as number | undefined) ?? hueOf(r.color));
  let best = rng.range(0, 360);
  let bestD = -1;
  for (let i = 0; i < 16; i++) {
    const h = rng.range(0, 360);
    let md = 360;
    for (const o of hues) {
      const d = Math.abs(h - o);
      md = Math.min(md, Math.min(d, 360 - d));
    }
    if (md > bestD) {
      bestD = md;
      best = h;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// kind evolution
// ---------------------------------------------------------------------------

const ADVANCED: ReligionKind[] = ['henotheism', 'monotheism', 'dualism', 'philosophy', 'pantheism', 'mystery_cult'];
// how readily faiths turn to higher forms: rising to the Renaissance, then settling as doctrine hardens
const ERA_MUL = [0.35, 1, 1.8, 2.3, 2.6, 2.8, 2.5, 2.1, 1.8, 1.5, 1.3];

function evolveKind(rt: Rt, parent: Religion, reason: BreakReason, era: number): ReligionKind {
  const rng = rt.ctx.rng;
  const boost = reason === 'reformation' ? 1.7 : reason === 'heresy' ? 1.3 : 0.9;
  const em = ERA_MUL[Math.max(0, Math.min(ERA_MUL.length - 1, Math.floor(era)))];
  const k = parent.kind;
  const roll = (pairs: [ReligionKind, number][]): ReligionKind => {
    for (const [kind, p] of pairs) if (rng.chance(Math.min(0.85, p * boost * (ADVANCED.includes(kind) ? em : 1)))) return kind;
    return k;
  };
  switch (k) {
    case 'polytheism': return roll([['henotheism', 0.3], ['monotheism', 0.12], ['dualism', 0.1], ['philosophy', 0.08]]);
    case 'henotheism': return roll([['monotheism', 0.4], ['dualism', 0.06], ['philosophy', 0.04]]);
    case 'animism': return roll([['polytheism', 0.2 * (era >= 1 ? 1.6 : 1)], ['ancestor_worship', 0.14], ['mystery_cult', 0.07], ['pantheism', 0.05]]);
    case 'ancestor_worship': return roll([['polytheism', 0.2 * (era >= 1 ? 1.6 : 1)], ['philosophy', 0.1], ['henotheism', 0.05]]);
    case 'monotheism': return roll([['dualism', 0.08], ['mystery_cult', 0.05], ['philosophy', 0.04]]);
    case 'mystery_cult': return roll([['monotheism', 0.2], ['philosophy', 0.1], ['henotheism', 0.1]]);
    case 'dualism': return roll([['monotheism', 0.25], ['philosophy', 0.05]]);
    case 'philosophy': return roll([['pantheism', 0.1], ['mystery_cult', 0.1], ['monotheism', 0.04]]);
    case 'pantheism': return roll([['philosophy', 0.12], ['monotheism', 0.05]]);
  }
}

function applyKind(rt: Rt, r: Religion, newKind: ReligionKind, cultureId: Id, env: Env, culture: Culture | undefined): string {
  const rng = rt.ctx.rng;
  const old = r.kind;
  r.kind = newKind;
  const v = culture?.values ?? ZERO_VALUES;
  const used = new Set(r.deities.map((d) => d.name.toLowerCase()));
  const usedEp = new Set(r.deities.map((d) => d.epithet));
  switch (newKind) {
    case 'henotheism':
      moveChiefFirst(rng, r.deities);
      if (r.deities.length < 2) r.deities.push(...pickDomains(rt, 2, env, v, culture?.ethos).map((d) => makeDeity(rt, cultureId, d, used, usedEp)));
      r.doctrines.pluralism = Math.min(r.doctrines.pluralism, 1);
      return `Elevates ${r.deities[0].name} above all other gods`;
    case 'monotheism': {
      if (!r.deities.length) r.deities = generateDeities(rt, cultureId, 'monotheism', env, v, culture?.ethos);
      else {
        moveChiefFirst(rng, r.deities);
        r.deities = [r.deities[0]];
        r.deities[0].epithet = oneOf(r.deities[0].epithet);
      }
      r.doctrines.proselytism = Math.max(1, r.doctrines.proselytism);
      r.doctrines.pluralism = Math.min(r.doctrines.pluralism, 1);
      if (r.doctrines.afterlife === 'ancestors') r.doctrines.afterlife = 'paradise';
      return `Declares that ${r.deities[0].name} is the only god`;
    }
    case 'dualism': {
      const light = r.deities.find((d) => ['sun', 'sky', 'wisdom', 'harvest', 'love'].includes(d.domain)) ?? r.deities[0];
      const dark = r.deities.find((d) => d !== light && ['death', 'night', 'trickery', 'fire', 'storm', 'war'].includes(d.domain));
      const out: Deity[] = light ? [light] : generateDeities(rt, cultureId, 'dualism', env, v, culture?.ethos).slice(0, 1);
      out.push(dark ?? makeDeity(rt, cultureId, 'death', used, usedEp));
      r.deities = out;
      r.doctrines.afterlife = rng.chance(0.6) ? 'paradise' : 'underworld';
      return `Teaches that ${out[0].name} and ${out[1].name} contend for the world`;
    }
    case 'philosophy':
      r.deities = [];
      r.doctrines.sacrifice = 'none';
      if (r.doctrines.clergy === 'shamans') r.doctrines.clergy = rng.chance(0.5) ? 'monastic' : 'none';
      return 'Abandons the gods for a discipline of the mind';
    case 'pantheism':
      r.deities = [];
      return 'Teaches that the divine is the world itself';
    case 'polytheism':
      if (r.deities.length < 3) r.deities = generateDeities(rt, cultureId, 'polytheism', env, v, culture?.ethos);
      return 'Opens the temple to a full pantheon of gods';
    case 'ancestor_worship':
      r.doctrines.afterlife = 'ancestors';
      return 'Turns from the spirits to the honoured dead';
    case 'mystery_cult':
      r.deities = r.deities.slice(0, 2);
      if (!r.tenets.includes('esotericism') && !r.tenets.some((t) => tenetsConflict(t, 'esotericism'))) r.tenets.push('esotericism');
      return 'Retreats into secret rites for the initiated';
    default:
      return `Becomes a ${old} no more`;
  }
}

// ---------------------------------------------------------------------------
// child doctrine mutation
// ---------------------------------------------------------------------------

type Mutation = { weight: number; apply: (d: Doctrines) => string | null };

function doctrineMutations(r: Pick<Religion, 'kind'>, reason: BreakReason, rng: Rng, era = 0): Mutation[] {
  const zeal = reason === 'heresy' ? 1.6 : reason === 'schism' ? 1 : 0.6;
  const order = reason === 'reformation' ? 1.8 : 1;
  return [
    {
      weight: 2 * zeal,
      apply: (d) => (d.clergy === 'priesthood' || d.clergy === 'theocratic' || d.clergy === 'monastic' ? ((d.clergy = 'none'), (d.headOfFaith = 'none'), 'Rejects the priesthood') : null),
    },
    { weight: 2.2 * zeal, apply: (d) => (!d.holyWar ? ((d.holyWar = true), 'Embraces holy war') : null) },
    { weight: 1 * order, apply: (d) => (d.holyWar ? ((d.holyWar = false), 'Renounces holy war') : null) },
    { weight: 1.5, apply: (d) => (d.proselytism < 2 ? ((d.proselytism++), 'Takes up the missionary calling') : null) },
    { weight: 1, apply: (d) => (d.proselytism > 0 ? ((d.proselytism--), 'Turns inward, abandoning missions') : null) },
    { weight: 1.8 * zeal, apply: (d) => (d.pluralism > 0 ? ((d.pluralism--), 'Condemns the tolerance of the old faith') : null) },
    { weight: 1.5 * order, apply: (d) => (d.pluralism < 2 ? ((d.pluralism++), 'Preaches tolerance of other creeds') : null) },
    { weight: 1.5 * order, apply: (d) => (d.clergy === 'shamans' || d.clergy === 'none' ? ((d.clergy = 'priesthood'), 'Establishes a formal priesthood') : null) },
    { weight: 0.8 * order, apply: (d) => (d.clergy === 'priesthood' ? ((d.clergy = 'monastic'), 'Gathers its clergy into monastic orders') : null) },
    { weight: 0.5, apply: (d) => (d.clergy === 'priesthood' && d.headOfFaith !== 'none' ? ((d.clergy = 'theocratic'), 'Places the priesthood above kings') : null) },
    { weight: 1, apply: (d) => (d.headOfFaith === 'spiritual' ? ((d.headOfFaith = 'temporal'), 'Crowns its high priest as a temporal ruler') : null) },
    { weight: 1.2 * zeal, apply: (d) => (d.headOfFaith !== 'none' ? ((d.headOfFaith = 'none'), 'Denies the authority of the high priest') : null) },
    { weight: 0.8 * order, apply: (d) => (d.headOfFaith === 'none' && d.clergy !== 'none' ? ((d.headOfFaith = 'spiritual'), 'Raises a high priest above the clergy') : null) },
    { weight: 1, apply: (d) => (d.marriage !== 'monogamy' ? ((d.marriage = 'monogamy'), 'Enjoins monogamy') : ((d.marriage = 'polygamy'), 'Permits plural marriage')) },
    { weight: 1.2, apply: (d) => (d.sacrifice === 'human' ? ((d.sacrifice = 'animal'), 'Abolishes human sacrifice') : d.sacrifice === 'animal' ? ((d.sacrifice = 'offerings'), 'Replaces blood with offerings of grain') : d.sacrifice === 'offerings' ? ((d.sacrifice = 'animal'), 'Demands animal sacrifice') : null) },
    // no sect of the machine ages brings back the sacrificial knife
    { weight: era >= 6 ? 0 : 0.6 * zeal, apply: (d) => (d.sacrifice !== 'human' && r.kind !== 'philosophy' ? ((d.sacrifice = 'human'), 'Revives human sacrifice') : null) },
    { weight: 0.8, apply: (d) => (d.gender === 'any_clergy' ? ((d.gender = 'female_clergy'), 'Reserves the priesthood for women') : d.gender === 'female_clergy' ? ((d.gender = 'any_clergy'), 'Opens the priesthood to men and women alike') : ((d.gender = 'any_clergy'), 'Opens the priesthood to women')) },
    {
      weight: 0.8,
      apply: (d) => {
        const options = (['reincarnation', 'paradise', 'ancestors', 'oblivion', 'underworld'] as const).filter((a) => a !== d.afterlife);
        const next = rng.pick(options);
        d.afterlife = next;
        return `Teaches a different fate for the soul (${next})`;
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// public: generate
// ---------------------------------------------------------------------------

const ROOT_KIND_WEIGHTS: [ReligionKind, number][] = [
  ['animism', 3], ['ancestor_worship', 2.2], ['polytheism', 3], ['henotheism', 0.7], ['mystery_cult', 0.5], ['pantheism', 0.15],
];

export function generateReligion(rt: Rt, opts: CreateReligionOpts & { reason?: BreakReason; placeName?: string }): Religion {
  const { ctx, world } = rt;
  const rng = ctx.rng;
  const parent = opts.parentId !== undefined ? world.religions.get(opts.parentId) : undefined;
  const culture = world.cultures.get(opts.cultureId);
  const env = sampleEnv(rt, opts.originX, opts.originY);
  const founder = opts.founderId !== undefined ? world.characters.get(opts.founderId) : undefined;
  const year = yearOf(world.tick);
  const id = ctx.newId();

  let kind: ReligionKind;
  let deities: Deity[];
  let tenets: string[];
  let doctrines: Doctrines;
  let organized: boolean;
  let name: string;
  let adherent: string;
  let stem: string;
  let hue: number;
  let sat: number;
  let lit: number;
  const changes: string[] = [];
  let reason: BreakReason | null = null;

  if (!parent) {
    const era = culture?.era ?? 0;
    const ethos = culture?.ethos;
    const kw = ROOT_KIND_WEIGHTS.map(([k, w]) => {
      let x = w;
      if (k === 'mystery_cult' && ethos === 'spiritual') x *= 2.5;
      if (k === 'ancestor_worship' && (culture?.values.tradition ?? 0) > 0.3) x *= 1.6;
      if (k === 'henotheism' && era >= 2) x *= 2.5;
      if (k === 'polytheism' && era >= 2) x *= 1.5;
      return x;
    });
    kind = opts.kind ?? rng.weighted(ROOT_KIND_WEIGHTS.map(([k]) => k), kw) ?? 'animism';
    deities = generateDeities(rt, opts.cultureId, kind, env, culture?.values ?? ZERO_VALUES, ethos);
    organized = kind === 'philosophy' || era >= 3 ? rng.chance(0.5) : false;
    const g = genCtx(kind, culture, env, deities, organized);
    const count = kind === 'pantheism' || kind === 'philosophy' ? rng.int(2, 3) : rng.int(2, 4);
    tenets = chooseTenets(rt, g, count);
    doctrines = rootDoctrines(rt, kind, tenets, g, culture, organized);
    const word = cname(rt, opts.cultureId, 'word');
    stem = word;
    ({ name, adherent } = buildName(
      rng,
      {
        kind, reason: 'root', stem: word, chief: deities[0]?.name ?? null, second: deities[1]?.name ?? null, deityCount: deities.length,
        founder: null, place: cname(rt, opts.cultureId, 'place'), tenets, kindChanged: false, dir: null,
      },
      takenNames(world.religions.values()),
    ));
    hue = pickHue(rt);
    sat = rng.range(0.5, 0.72);
    lit = rng.range(0.45, 0.6);
  } else {
    reason = opts.reason ?? (rng.weighted<BreakReason>(['heresy', 'schism', 'reformation'], [3, 2.5, 1]) ?? 'schism');
    kind = parent.kind;
    deities = parent.deities.map((d) => ({ ...d }));
    tenets = parent.tenets.slice();
    doctrines = { ...parent.doctrines };
    organized = parent.organized && rng.chance(reason === 'reformation' ? 0.7 : 0.35);
    const child: Religion = { kind, deities, tenets, doctrines, organized } as Religion;

    if (opts.kind && opts.kind !== kind) changes.push(applyKind(rt, child, opts.kind, opts.cultureId, env, culture));
    else {
      const nk = evolveKind(rt, parent, reason, culture?.era ?? 0);
      if (nk !== kind) changes.push(applyKind(rt, child, nk, opts.cultureId, env, culture));
    }
    kind = child.kind;
    deities = child.deities;

    // doctrine changes
    const nDoc = rng.int(1, 2);
    const muts = doctrineMutations(child, reason, rng, culture?.era ?? 0);
    for (let i = 0; i < nDoc; i++) {
      for (let tries = 0; tries < 8; tries++) {
        const m = rng.weighted(muts, muts.map((x) => x.weight));
        if (!m) break;
        const msg = m.apply(child.doctrines);
        if (msg) {
          changes.push(msg);
          break;
        }
      }
    }
    // tenet swaps
    const g = genCtx(kind, culture, env, deities, organized);
    const flavorBoost = (f: TenetFlavor): number =>
      f === 'neutral' ? 1 : reason === 'heresy' ? (f === 'zeal' ? 2.6 : 0.5) : reason === 'reformation' ? (f === 'order' || f === 'open' ? 2.4 : 0.5) : 1.3;
    const nSwap = rng.int(1, 2);
    for (let i = 0; i < nSwap; i++) {
      if (child.tenets.length === 0) break;
      const dropIdx = rng.int(0, child.tenets.length - 1);
      const dropped = child.tenets[dropIdx];
      const remaining = child.tenets.filter((_, j) => j !== dropIdx);
      const [added] = chooseTenets(rt, g, 1, remaining, flavorBoost);
      if (added && added !== dropped) {
        child.tenets = [...remaining, added];
        changes.push(`Drops ${TENET_BY_ID[dropped]?.name ?? dropped}; embraces ${TENET_BY_ID[added]?.name ?? added}`);
      }
    }
    if (child.tenets.length < 4 && rng.chance(0.35)) {
      const [added] = chooseTenets(rt, g, 1, child.tenets, flavorBoost);
      if (added) {
        child.tenets.push(added);
        changes.push(`Embraces ${TENET_BY_ID[added]?.name ?? added}`);
      }
    }
    tenets = child.tenets;
    doctrines = child.doctrines;
    organized = child.organized;
    if (tenets.includes('holy_warriors')) doctrines.holyWar = true;
    if (tenets.includes('proselytizers')) doctrines.proselytism = Math.max(1, doctrines.proselytism);
    if (tenets.includes('pacifism')) doctrines.holyWar = false;

    const pstem = (parent.ext?.stem as string | undefined) ?? cname(rt, opts.cultureId, 'word');
    stem = reason !== 'schism' && rng.chance(0.5) ? cname(rt, opts.cultureId, 'word') : pstem;
    const fname = founder?.name ?? (rng.chance(0.6) ? personName(rt, opts.cultureId, rng.chance(0.5) ? 'm' : 'f') : null);
    if (opts.name) {
      name = opts.name;
      adherent = demonym(opts.name.split(' ').pop() ?? stem, rng);
    } else {
      const dx = opts.originX - parent.originX;
      const dy = opts.originY - parent.originY;
      const dir = Math.abs(dx) + Math.abs(dy) < 6 ? null : Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'Eastern' : 'Western') : dy > 0 ? 'Southern' : 'Northern';
      ({ name, adherent } = buildName(
        rng,
        {
          kind, reason, stem, chief: deities[0]?.name ?? null, second: deities[1]?.name ?? null, deityCount: deities.length,
          founder: fname, place: opts.placeName ?? cname(rt, opts.cultureId, 'place'), tenets, parent, kindChanged: kind !== parent.kind, dir,
        },
        takenNames(world.religions.values()),
      ));
    }
    const ph = (parent.ext?.hue as number | undefined) ?? hueOf(parent.color);
    hue = (ph + (rng.chance(0.5) ? 1 : -1) * rng.range(14, 32) + 360) % 360;
    sat = clamp(rng.range(0.45, 0.78), 0.4, 0.85);
    lit = clamp(rng.range(0.4, 0.62), 0.35, 0.68);
  }

  if (opts.name && !parent) name = opts.name;
  if (organized && !parent) {
    const tmp = { tenets, doctrines, kind, organized: false } as Religion;
    applyOrganization(rt, tmp);
    tenets = tmp.tenets;
  } else if (organized && parent && doctrines.clergy !== 'priesthood' && doctrines.clergy !== 'theocratic' && doctrines.clergy !== 'monastic') {
    const tmp = { tenets, doctrines, kind, organized: false } as Religion;
    applyOrganization(rt, tmp);
  }

  const r: Religion = {
    id,
    name,
    adherent,
    color: hsl(hue, sat, lit),
    parentId: parent ? parent.id : null,
    foundedTick: world.tick,
    extinctTick: null,
    founderId: opts.founderId ?? null,
    originX: opts.originX,
    originY: opts.originY,
    kind,
    deities,
    tenets,
    doctrines,
    organized,
    holySites: [],
    headId: null,
    fervor: parent ? rng.int(65, 80) : 50,
    divineFavor: 0,
    followers: 0,
    symbolSeed: Math.floor(rng.next() * 0x7fffffff),
    ext: {
      hue,
      stem,
      createdYear: year,
      lastBreakTick: world.tick,
      ...(parent
        ? {
            lineage: {
              parentId: parent.id,
              rootId: (parent.ext?.lineage?.rootId as Id | undefined) ?? parent.id,
              generation: ((parent.ext?.lineage?.generation as number | undefined) ?? 0) + 1,
              reason,
              changes,
            },
          }
        : {}),
    },
  };
  return r;
}

/**
 * An established faith slowly changes its own nature over the centuries (polytheism -> henotheism ->
 * monotheism, folk spirits -> a pantheon ...). Returns the kind it left and a description, or null.
 */
export function evolveInPlace(rt: Rt, r: Religion, era: number): { from: ReligionKind; text: string } | null {
  const nk = evolveKind(rt, r, 'reformation', era);
  if (nk === r.kind) return null;
  const from = r.kind;
  const cw = rt.stats.get(r.id)?.cultureW ?? {};
  let cid = -1;
  let bw = -1;
  for (const k in cw) if (cw[k] > bw) ((bw = cw[k]), (cid = +k));
  const culture = rt.world.cultures.get(cid);
  const env = sampleEnv(rt, r.originX, r.originY);
  const text = applyKind(rt, r, nk, culture?.id ?? -1, env, culture);
  const hist = (r.ext.kindHistory as string[] | undefined) ?? [];
  hist.push(`${from}>${nk}@${yearOf(rt.world.tick)}`);
  r.ext.kindHistory = hist;
  return { from, text };
}

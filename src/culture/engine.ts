// CultureEngine: creation, naming, modifiers and acceptance. Built per install(ctx); caches are
// rebuilt on 'worldReady' so nothing here is persistent state.

import { MOD_KEYS, type CreateCultureOpts, type CultureApi, type Ctx, type InfoEntry, type ModKey, type NameKind } from '../core/api';
import { MAX_ERA } from '../core/constants';
import { years, clamp, hsl } from '../core/util';
import type { ArchStyle, Culture, CultureValues, Ethos, GenderLaw, Id, Sex } from '../core/types';
import {
  ERA_COMPLETE, ETHOS, INNOVATION_BY_ID, INNOVATIONS, INNOV_BY_ERA, TRADITIONS, TRADITION_BY_ID,
  eraName, ethosInfo, innovationInfo, traditionInfo, type Fx, type TraditionDef,
} from './catalog';
import { sampleEnv, type Env } from './env';
import {
  cap, deriveLang, drawPerson, genDeity, genDynasty, genEthnonym, genPlace, genRealm, genWord, join, makeLang,
  mixLang, newPool, pickArch, shiftWord, POOL_SIZE, type Lang, type Pool,
} from './lang';

const VALUE_KEYS: (keyof CultureValues)[] = ['militarism', 'piety', 'tradition', 'collectivism', 'hierarchy', 'xenophobia', 'mercantilism'];
const ETHOS_LIST = Object.keys(ETHOS) as Ethos[];
const KEY_INDEX = new Map<string, number>(MOD_KEYS.map((k, i) => [k, i]));
export const MAX_TRADITIONS = 5;

export interface CultureWorldExt {
  usedArch: Record<string, number>;
  usedStyle: Record<string, number>;
  eraFirst: Record<number, Id>;
  hybrids: Record<string, Id>;
  rootCount: number;
}

export function worldExt(w: { ext: Record<string, any> }): CultureWorldExt {
  let e = w.ext.culture as CultureWorldExt | undefined;
  if (!e) {
    e = { usedArch: {}, usedStyle: {}, eraFirst: {}, hybrids: {}, rootCount: 0 };
    w.ext.culture = e;
  }
  return e;
}

export interface HistStats {
  war: number; // 0..1
  trade: number;
  city: number;
}

/** Score how well a tradition fits a culture's ethos, values, environment and recent history. */
export function tradScore(d: TraditionDef, ethos: Ethos, values: CultureValues, env: string[], era: number, hist?: HistStats): number {
  if (d.minEra && era < d.minEra) return 0;
  let s = 0.25;
  if (d.ethos?.includes(ethos)) s += 1.2;
  for (const t of d.env ?? []) if (env.includes(t)) s += 1.6;
  for (const k in d.vals) s += (d.vals[k as keyof CultureValues]! * values[k as keyof CultureValues]) * 1.3;
  if (hist && d.hist) {
    s += (d.hist.war ?? 0) * hist.war * 1.5 + (d.hist.trade ?? 0) * hist.trade * 1.5 + (d.hist.city ?? 0) * hist.city * 1.5;
  }
  return Math.max(0.03, s);
}

export class CultureEngine {
  private modCache = new Map<Id, { sig: number; ethos: string; v: Float32Array }>();
  private accCache = new Map<number, number>();

  constructor(readonly ctx: Ctx) {
    ctx.events.on('worldReady', () => this.clearCaches());
  }

  get world() {
    return this.ctx.world;
  }

  clearCaches(): void {
    this.modCache.clear();
    this.accCache.clear();
  }
  invalidate(id: Id): void {
    this.modCache.delete(id);
    this.accCache.clear();
  }
  clearAcceptance(): void {
    this.accCache.clear();
  }

  // ------------------------------------------------------------------ queries

  living(): Culture[] {
    const out: Culture[] = [];
    for (const c of this.world.cultures.values()) if (c.extinctTick === null) out.push(c);
    return out;
  }

  // ------------------------------------------------------------------ modifiers

  modifier(cultureId: Id, key: ModKey): number {
    const c = this.world.cultures.get(cultureId);
    if (!c) return 0;
    const ki = KEY_INDEX.get(key);
    if (ki === undefined) return 0;
    const sig = c.traditions.length * 1000 + c.innovations.length;
    let e = this.modCache.get(cultureId);
    if (!e || e.sig !== sig || e.ethos !== c.ethos) {
      e = { sig, ethos: c.ethos, v: this.computeMods(c) };
      this.modCache.set(cultureId, e);
    }
    return e.v[ki];
  }

  private computeMods(c: Culture): Float32Array {
    const v = new Float32Array(MOD_KEYS.length);
    const add = (fx: Fx | undefined) => {
      if (!fx) return;
      for (const k in fx) {
        const i = KEY_INDEX.get(k);
        if (i !== undefined) v[i] += fx[k as ModKey]!;
      }
    };
    add(ETHOS[c.ethos]?.fx);
    for (const t of c.traditions) add(TRADITION_BY_ID.get(t)?.fx);
    for (const t of c.innovations) add(INNOVATION_BY_ID.get(t)?.fx);
    const navalI = KEY_INDEX.get('navalRange')!;
    for (let i = 0; i < v.length; i++) {
      const lim = i === navalI ? 1.0 : 0.8;
      v[i] = clamp(v[i], -lim, lim);
    }
    return v;
  }

  // ------------------------------------------------------------------ acceptance

  private ancestry(c: Culture): Id[] {
    const chain: Id[] = [c.id];
    let cur: Culture | undefined = c;
    for (let g = 0; g < 24 && cur && cur.parentId !== null; g++) {
      chain.push(cur.parentId);
      cur = this.world.cultures.get(cur.parentId);
    }
    return chain;
  }

  private valueSim(a: Culture, b: Culture): number {
    let d = 0;
    for (const k of VALUE_KEYS) d += Math.abs(a.values[k] - b.values[k]);
    return 1 - d / (VALUE_KEYS.length * 2);
  }

  acceptance(aId: Id, bId: Id): number {
    if (aId === bId) return 1;
    const key = aId * 1048576 + bId;
    const hit = this.accCache.get(key);
    if (hit !== undefined) return hit;
    const a = this.world.cultures.get(aId);
    const b = this.world.cultures.get(bId);
    if (!a || !b) return 0.25;
    const sim = this.valueSim(a, b);
    const xen = (a.values.xenophobia + 1) / 2; // 0..1
    let r: number;
    const linked = (x: Culture, y: Culture) => x.parentId === y.id || x.ext.hybridWith === y.id;
    if (linked(a, b) || linked(b, a)) {
      r = 0.85 + (sim - 0.5) * 0.04;
    } else if (a.heritageId === b.heritageId) {
      const ca = this.ancestry(a);
      const cb = this.ancestry(b);
      let d = ca.length + cb.length;
      for (let i = 0; i < ca.length; i++) {
        const j = cb.indexOf(ca[i]);
        if (j >= 0) {
          d = i + j;
          break;
        }
      }
      r = 0.85 - 0.1 * (d - 1) + (sim - 0.5) * 0.06 - 0.04 * Math.max(0, xen - 0.5);
      r = clamp(r, 0.5, 0.85);
    } else {
      r = clamp(0.1 + 0.32 * sim - 0.08 * xen + 0.05, 0.1, 0.4);
    }
    this.accCache.set(key, r);
    return r;
  }

  // ------------------------------------------------------------------ languages & names

  lang(c: Culture): Lang {
    let l = c.ext.lang as Lang | undefined;
    if (!l) {
      const wx = worldExt(this.world);
      const env = (c.ext.env as string[] | undefined) ?? [];
      const arch = pickArch(this.ctx.rng, env, wx.usedArch);
      wx.usedArch[arch] = (wx.usedArch[arch] ?? 0) + 1;
      l = makeLang(this.ctx.rng, arch);
      c.ext.lang = l;
    }
    return l;
  }
  pool(c: Culture): Pool {
    let p = c.ext.pool as Pool | undefined;
    if (!p) {
      p = newPool();
      c.ext.pool = p;
    }
    return p;
  }

  personName(cultureId: Id, sex: Sex): string {
    const c = this.world.cultures.get(cultureId);
    if (!c) return sex === 'm' ? 'Aldric' : 'Elena';
    return drawPerson(this.lang(c), this.pool(c), this.ctx.rng, sex);
  }

  name(cultureId: Id, kind: NameKind): string {
    const c = this.world.cultures.get(cultureId);
    if (!c) return 'Nowhere';
    const l = this.lang(c);
    const p = this.pool(c);
    const rng = this.ctx.rng;
    switch (kind) {
      case 'place': return genPlace(l, p, rng);
      case 'dynasty': return genDynasty(l, p, rng);
      case 'deity': return genDeity(l, p, rng);
      case 'realm': return genRealm(l, p, rng);
      default: return genWord(l, rng);
    }
  }

  // ------------------------------------------------------------------ creation

  private pickEthos(env: string[], exclude?: Ethos): Ethos {
    const w = ETHOS_LIST.map((e) => {
      if (e === exclude) return 0;
      let x = 1;
      for (const t of env) x *= ETHOS[e].env[t] ?? 1;
      return x;
    });
    return this.ctx.rng.weighted(ETHOS_LIST, w) ?? 'communal';
  }

  private pickStyle(env: Env, ethos: Ethos): ArchStyle {
    const rng = this.ctx.rng;
    const used = worldExt(this.world).usedStyle;
    const t = env.tags;
    const has = (x: string) => t.includes(x);
    let forced: ArchStyle | null = null;
    if (has('desert') && rng.chance(0.85)) forced = 'adobe';
    else if (has('steppe') && rng.chance(0.8)) forced = 'yurt';
    else if (has('jungle') && rng.chance(0.85)) forced = 'jungle';
    else if (has('cold') && rng.chance(0.85)) forced = has('mountain') && rng.chance(0.3) ? 'stone' : rng.chance(0.65) ? 'nordic' : 'timber';
    if (forced) return forced;
    const styles: ArchStyle[] = ['stone', 'timber', 'marble', 'pagoda', 'nordic', 'adobe', 'yurt', 'jungle'];
    const base: Record<ArchStyle, number> = { stone: 0.3, timber: 0.3, marble: 0.22, pagoda: 0.2, nordic: 0.03, adobe: 0.03, yurt: 0.02, jungle: 0.03 };
    if (has('hot')) { base.marble *= 1.5; base.adobe *= 3; }
    if (has('mountain')) base.stone *= 1.8;
    if (has('forest')) { base.timber *= 1.6; base.nordic *= 3; }
    if (ethos === 'scholarly' || ethos === 'courtly') { base.pagoda *= 1.6; base.marble *= 1.4; }
    if (ethos === 'seafaring' || ethos === 'mercantile') base.marble *= 1.7;
    if (ethos === 'warlike' || ethos === 'stoic') { base.stone *= 1.5; base.timber *= 1.2; }
    if (ethos === 'communal') base.timber *= 1.5;
    const w = styles.map((s) => base[s] / (1 + (used[s] ?? 0) * 0.7));
    return rng.weighted(styles, w) ?? 'stone';
  }

  private makeValues(ethos: Ethos): CultureValues {
    const rng = this.ctx.rng;
    const base = ETHOS[ethos].values;
    const v = {} as CultureValues;
    for (const k of VALUE_KEYS) v[k] = clamp((base[k] ?? 0) + rng.gauss() * (base[k] !== undefined ? 0.18 : 0.3), -1, 1);
    return v;
  }

  private pickTraditions(n: number, ethos: Ethos, values: CultureValues, env: string[], era: number, have: string[] = [], hist?: HistStats): string[] {
    const out: string[] = [];
    for (let i = 0; i < n; i++) {
      const pool = TRADITIONS.filter((t) => !have.includes(t.id) && !out.includes(t.id));
      const w = pool.map((t) => tradScore(t, ethos, values, env, era, hist));
      const pick = this.ctx.rng.weighted(pool, w);
      if (pick) out.push(pick.id);
    }
    return out;
  }

  /** Pick a fresh tradition for an existing culture (used by the sim). */
  pickTradition(c: Culture, hist?: HistStats): string | null {
    const env = (c.ext.env as string[]) ?? [];
    return this.pickTraditions(1, c.ethos, c.values, env, c.era, c.traditions, hist)[0] ?? null;
  }

  private pickHue(): { h: number; s: number; l: number } {
    const rng = this.ctx.rng;
    const hues: number[] = [];
    for (const c of this.world.cultures.values()) if (c.extinctTick === null && typeof c.ext.hue === 'number') hues.push(c.ext.hue);
    let best = rng.range(0, 360);
    let bestD = -1;
    for (let i = 0; i < 18; i++) {
      const h = rng.range(0, 360);
      let md = 360;
      for (const o of hues) md = Math.min(md, Math.abs(((h - o + 540) % 360) - 180));
      if (md > bestD) { bestD = md; best = h; }
    }
    return { h: best, s: rng.range(0.5, 0.75), l: rng.range(0.45, 0.58) };
  }

  private uniqueName(base: () => string): string {
    const names = new Set<string>();
    for (const c of this.world.cultures.values()) names.add(c.name);
    let n = base();
    for (let t = 0; t < 12 && names.has(n); t++) n = base();
    return n;
  }

  createCulture(opts: CreateCultureOpts): Culture {
    const { world, ctx } = this;
    const rng = ctx.rng;
    const parent = opts.parentId !== undefined ? world.cultures.get(opts.parentId) : undefined;
    const other = parent && opts.hybridWithId !== undefined ? world.cultures.get(opts.hybridWithId) : undefined;
    const wx = worldExt(world);
    const id = ctx.newId();
    const env = sampleEnv(world, Math.round(opts.originX), Math.round(opts.originY));
    const ext: Record<string, any> = { env: env.tags };

    let ethos: Ethos;
    let values: CultureValues;
    let traditions: string[];
    let innovations: string[];
    let era = 0;
    let archStyle: ArchStyle;
    let genderLaw: GenderLaw;
    let skinTone: number;
    let hairTone: number;
    let hue: { h: number; s: number; l: number };
    let lang: Lang;
    let pool: Pool = newPool();
    let heritageId = id;
    let picks: number[] = [];

    if (!parent) {
      // ---------------- root culture
      ethos = this.pickEthos(env.tags);
      values = this.makeValues(ethos);
      traditions = this.pickTraditions(rng.chance(0.5) ? 2 : 1, ethos, values, env.tags, 0);
      innovations = ['stone_tools'];
      if (rng.chance(0.5)) {
        const extra = INNOV_BY_ERA[0].filter((i) => i.id !== 'stone_tools');
        const w = extra.map((i) => 1 + (i.aff?.includes(ethos) ? 1.5 : 0) + (i.env?.some((e) => env.tags.includes(e)) ? 1.5 : 0));
        const p = rng.weighted(extra, w);
        if (p) innovations.push(p.id);
      }
      archStyle = this.pickStyle(env, ethos);
      genderLaw = rng.weighted<GenderLaw>(
        ['male_preference', 'male_only', 'equal', 'female_preference', 'female_only'],
        [0.4, 0.25, 0.2, 0.1, 0.05],
      )!;
      const t = env.temp / 255;
      skinTone = clamp(0.12 + 0.72 * Math.pow(t, 1.1) + rng.gauss() * 0.07, 0, 1);
      hairTone = skinTone > 0.55
        ? rng.weighted([0, 1, 2, 5], [8, 2, 1, 0.1])!
        : rng.weighted([0, 1, 2, 3, 4, 5], [2, 3, 4, 1.2, 2, 0.3])!;
      hue = this.pickHue();
      const arch = pickArch(rng, env.tags, wx.usedArch);
      wx.usedArch[arch] = (wx.usedArch[arch] ?? 0) + 1;
      lang = makeLang(rng, arch);
      if ((wx.usedArch[arch] ?? 0) > 1) lang = deriveLang(lang, rng, 2).lang; // same family of sounds, but visibly altered
      wx.rootCount++;
    } else if (!other) {
      // ---------------- child culture: inherits, then drifts
      ethos = parent.ethos;
      if (rng.chance(0.2)) ethos = this.pickEthos(env.tags, parent.ethos);
      values = { ...parent.values };
      const axes = rng.shuffle(VALUE_KEYS.slice()).slice(0, rng.int(1, 2));
      for (const k of axes) values[k] = clamp(values[k] + (rng.chance(0.5) ? 1 : -1) * rng.range(0.12, 0.3), -1, 1);
      traditions = parent.traditions.slice();
      if (rng.chance(0.4) && traditions.length) {
        traditions.splice(rng.int(0, traditions.length - 1), 1);
        const add = this.pickTraditions(1, ethos, values, env.tags, parent.era, traditions)[0];
        if (add) traditions.push(add);
      }
      innovations = parent.innovations.slice();
      era = parent.era;
      archStyle = rng.chance(0.8) ? parent.archStyle : this.pickStyle(env, ethos);
      genderLaw = rng.chance(0.1) ? rng.pick<GenderLaw>(['male_preference', 'equal', 'female_preference']) : parent.genderLaw;
      skinTone = clamp(parent.skinTone + (env.temp / 255 - 0.5) * 0.04 + rng.gauss() * 0.04, 0, 1);
      hairTone = parent.hairTone;
      const ph = (parent.ext.hue as number | undefined) ?? 0;
      hue = {
        h: ph + (rng.chance(0.5) ? 1 : -1) * rng.range(10, 20),
        s: clamp(((parent.ext.sat as number) ?? 0.6) + rng.range(-0.08, 0.08), 0.4, 0.8),
        l: clamp(((parent.ext.lit as number) ?? 0.5) + rng.range(-0.05, 0.05), 0.4, 0.62),
      };
      const pl = this.lang(parent);
      const d = deriveLang(pl, rng, 2);
      lang = d.lang;
      picks = d.picks;
      heritageId = parent.heritageId;
      const pp = this.pool(parent);
      pool = {
        m: pp.m.map((x) => cap(shiftWord(x, picks, lang))),
        f: pp.f.map((x) => cap(shiftWord(x, picks, lang))),
        p: pp.p.map((x) => shiftWord(x, picks, lang)),
      };
    } else {
      // ---------------- hybrid culture: blends both parents
      ethos = rng.chance(0.5) ? parent.ethos : other.ethos;
      values = {} as CultureValues;
      for (const k of VALUE_KEYS) values[k] = clamp((parent.values[k] + other.values[k]) / 2 + rng.gauss() * 0.05, -1, 1);
      const all = Array.from(new Set(parent.traditions.concat(other.traditions)));
      traditions = rng.shuffle(all).slice(0, rng.int(2, 3));
      const newT = this.pickTraditions(1, ethos, values, env.tags, Math.max(parent.era, other.era), traditions)[0];
      if (newT && rng.chance(0.4)) traditions.push(newT);
      innovations = Array.from(new Set(parent.innovations.concat(other.innovations)));
      era = Math.max(parent.era, other.era);
      archStyle = rng.chance(0.5) ? parent.archStyle : other.archStyle;
      genderLaw = rng.chance(0.5) ? parent.genderLaw : other.genderLaw;
      skinTone = (parent.skinTone + other.skinTone) / 2;
      hairTone = rng.chance(0.5) ? parent.hairTone : other.hairTone;
      const ha = (parent.ext.hue as number) ?? 0;
      const hb = (other.ext.hue as number) ?? 0;
      const diff = ((hb - ha + 540) % 360) - 180;
      hue = { h: ha + diff / 2 + rng.range(-8, 8), s: rng.range(0.5, 0.72), l: rng.range(0.45, 0.58) };
      lang = mixLang(this.lang(parent), this.lang(other), rng);
      heritageId = parent.heritageId;
      ext.hybridWith = other.id;
      const pa = this.pool(parent);
      const pb = this.pool(other);
      const sh = (arr: string[], n: number) => rng.shuffle(arr.slice()).slice(0, n);
      pool = { m: sh(pa.m, 10).concat(sh(pb.m, 10)), f: sh(pa.f, 10).concat(sh(pb.f, 10)), p: sh(pa.p, 6).concat(sh(pb.p, 6)) };
    }

    // ---------------- name
    let name: string;
    if (opts.name) {
      name = opts.name;
      lang.ethnoStem = opts.name.toLowerCase();
    } else if (parent && !other && parent.ext.lang?.ethnoStem) {
      const stem = shiftWord(parent.ext.lang.ethnoStem, picks, lang);
      const suf = lang.ethnoSuf[0] ?? 'ar';
      let cand = cap(join(stem, suf, lang));
      const taken = new Set<string>();
      for (const c of world.cultures.values()) taken.add(c.name);
      if (taken.has(cand) || cand.length < 4 || cand.length > 10) cand = this.uniqueName(() => genEthnonym(lang, rng));
      else lang.ethnoStem = stem;
      name = cand;
    } else {
      name = this.uniqueName(() => genEthnonym(lang, rng));
      // genEthnonym sets ethnoStem on every call; keep it consistent with the final name
    }

    ext.lang = lang;
    ext.pool = pool;
    ext.hue = ((hue.h % 360) + 360) % 360;
    ext.sat = hue.s;
    ext.lit = hue.l;
    ext.baseVals = { ...values };
    ext.rp = 0;
    ext.nextTrad = world.tick + years(rng.range(50, 120));
    ext.lastAlive = world.tick;
    ext.lastDiv = world.tick;

    const culture: Culture = {
      id,
      name,
      color: hsl(ext.hue, hue.s, hue.l),
      parentId: parent ? parent.id : null,
      heritageId,
      foundedTick: world.tick,
      extinctTick: null,
      originX: Math.round(opts.originX),
      originY: Math.round(opts.originY),
      ethos,
      values,
      traditions,
      innovations,
      era,
      archStyle,
      genderLaw,
      skinTone,
      hairTone,
      population: 0,
      ext,
    };
    wx.usedStyle[archStyle] = (wx.usedStyle[archStyle] ?? 0) + 1;
    world.cultures.set(id, culture);
    ctx.events.emit('cultureCreated', { cultureId: id, parentId: parent ? parent.id : null });
    this.clearAcceptance();
    return culture;
  }

  api(): CultureApi {
    return {
      createCulture: (o) => this.createCulture(o),
      personName: (c, s) => this.personName(c, s),
      name: (c, k) => this.name(c, k),
      acceptance: (a, b) => this.acceptance(a, b),
      modifier: (c, k) => this.modifier(c, k),
      traditionInfo: (id): InfoEntry => traditionInfo(id),
      innovationInfo: (id): InfoEntry => innovationInfo(id),
      ethosInfo: (e): InfoEntry => ethosInfo(e),
      eraName: (e) => eraName(e),
      advanceToEra: (id, era) => this.advanceToEra(id, era),
    };
  }

  // ------------------------------------------------------------------ eras

  /**
   * Bring a living culture up to `era` at once (never backwards). Everything the earlier eras had to teach
   * is learned, research in progress is dropped, and the leap is chronicled and announced once.
   */
  advanceToEra(cultureId: Id, era: number): void {
    const { world, ctx } = this;
    const c = world.cultures.get(cultureId);
    if (!c || c.extinctTick !== null || !Number.isFinite(era)) return;
    const target = clamp(Math.floor(era), 0, MAX_ERA);
    if (target <= c.era) return;
    const known = new Set(c.innovations);
    for (const d of INNOVATIONS) if (d.era < target && !known.has(d.id)) c.innovations.push(d.id);
    const wx = worldExt(world);
    const first = wx.eraFirst[target] === undefined;
    // eras leapt over count as reached, so nobody is later hailed as the first into them
    for (let e = c.era + 1; e <= target; e++) wx.eraFirst[e] ??= c.id;
    c.era = target;
    c.ext.rp = 0;
    delete c.ext.target;
    this.invalidate(c.id);
    ctx.chronicle({
      category: 'culture',
      // at the dawn of an advanced world every people leaps at once: not news
      importance: world.tick === 0 ? 1 : first ? 3 : 2,
      text: first && world.tick > 0
        ? `The ${c.name} are the first people in the world to enter the ${eraName(target)}.`
        : `The ${c.name} enter the ${eraName(target)}.`,
      x: c.originX,
      y: c.originY,
      refs: [{ type: 'culture', id: c.id }],
    });
    ctx.events.emit('cultureEraAdvanced', { cultureId: c.id, era: target });
  }
}

export { ERA_COMPLETE, INNOVATIONS, POOL_SIZE };

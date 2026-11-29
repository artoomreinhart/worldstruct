// Static catalogues of the religion module: tenets, kinds, deity domains and epithets, and the
// computation of a faith's modifier table from its tenets / doctrines.

import { MOD_KEYS, type InfoEntry, type ModKey } from '../core/api';
import type { CultureValues, Doctrines, Ethos, Religion, ReligionKind } from '../core/types';

export type Effects = Partial<Record<ModKey, number>>;

/** Surroundings of a faith's birthplace, each 0..1 (fraction of nearby tiles). */
export interface Env {
  water: number;
  mountain: number;
  farm: number;
  forest: number;
  desert: number;
  river: number;
  cold: number;
  steppe: number;
  volcanic: number;
}

export interface GenCtx {
  kind: ReligionKind;
  ethos: Ethos | undefined;
  v: CultureValues;
  env: Env;
  doms: Set<string>;
  era: number;
  organized: boolean;
}

export type TenetFlavor = 'zeal' | 'order' | 'open' | 'neutral';

export interface TenetDef extends InfoEntry {
  effects: Effects;
  weight(g: GenCtx): number;
  excludes?: string[];
  /** Which kind of break-away favours adopting this tenet. */
  flavor: TenetFlavor;
}

const pos = (n: number): number => (n > 0 ? n : 0);
const neg = (n: number): number => (n < 0 ? -n : 0);
const is = (g: GenCtx, ...kinds: ReligionKind[]): boolean => kinds.includes(g.kind);
const eth = (g: GenCtx, ...e: Ethos[]): number => (g.ethos && e.includes(g.ethos) ? 1 : 0);
const dom = (g: GenCtx, ...d: string[]): number => (d.some((x) => g.doms.has(x)) ? 1 : 0);

function T(
  id: string,
  name: string,
  icon: string,
  desc: string,
  effects: Effects,
  flavor: TenetFlavor,
  weight: (g: GenCtx) => number,
  excludes: string[] = [],
): TenetDef {
  return { id, name, icon, desc, effects, flavor, weight, excludes };
}

export const TENETS: TenetDef[] = [
  T('warrior_cult', 'Warrior Cult', '⚔', 'Valour in battle is the surest road to the gods.',
    { armyQuality: 0.08, armyMorale: 0.1, warDesire: 0.1, manpower: 0.05 }, 'zeal',
    (g) => (is(g, 'philosophy', 'pantheism') ? 0 : 0.5 + 2.2 * pos(g.v.militarism) + 1.5 * eth(g, 'warlike') + 1.5 * dom(g, 'war')),
    ['pacifism']),
  T('pacifism', 'Pacifism', '☮', 'Blood spilled is a stain upon the soul; the faithful turn the other cheek.',
    { warDesire: -0.15, armyMorale: -0.05, stability: 0.06, popGrowth: 0.04, manpower: -0.04 }, 'order',
    (g) => 0.25 + 2 * neg(g.v.militarism) + 0.8 * eth(g, 'communal', 'scholarly') + (g.kind === 'philosophy' ? 1.5 : 0),
    ['warrior_cult', 'holy_warriors', 'ritual_sacrifice']),
  T('ancestor_veneration', 'Ancestor Veneration', '⚱', 'The dead watch over the living and must be honoured at the hearth.',
    { stability: 0.06, assimilationResist: 0.08, fervor: 0.03, conversionResist: 0.06, legitimacy: 0.05 }, 'neutral',
    (g) => (g.kind === 'ancestor_worship' ? 6 : g.kind === 'animism' ? 1.2 : 0.5 + 1.5 * pos(g.v.tradition))),
  T('sacred_kingship', 'Sacred Kingship', '♛', 'Rulers govern by divine right, kin or vessel to the gods.',
    { legitimacy: 0.12, stability: 0.05, prestige: 0.06 }, 'order',
    (g) => 0.3 + 1.5 * pos(g.v.hierarchy) + eth(g, 'courtly')),
  T('asceticism', 'Asceticism', '🕯', 'Denial of the flesh purifies the spirit.',
    { taxIncome: -0.06, piety: 0.12, health: 0.04, fervor: 0.08 }, 'zeal',
    (g) => 0.35 + (g.kind === 'philosophy' ? 2 : 0) + 1.2 * eth(g, 'stoic') + 0.5 * (g.kind === 'mystery_cult' ? 1 : 0) + 0.6 * g.env.cold,
    ['communal_feasts', 'ecstatic_rites']),
  T('ritual_sacrifice', 'Ritual Sacrifice', '🔥', 'The gods are fed with blood, and in return they feed the land.',
    { fervor: 0.12, armyMorale: 0.05, unrest: 0.15, conversionResist: 0.05, health: -0.03 }, 'zeal',
    (g) => (is(g, 'philosophy', 'pantheism', 'monotheism') ? 0.05 : (0.4 + 1.2 * pos(g.v.militarism) + dom(g, 'war', 'death')) * (g.era >= 6 ? 0.08 : g.era >= 3 ? 0.4 : 1)),
    ['pacifism']),
  T('proselytizers', 'Proselytizers', '📯', 'The truth must be carried to every hearth.',
    { conversionPower: 0.2, piety: 0.03 }, 'open',
    (g) => 0.2 + (g.kind === 'monotheism' ? 2 : 0) + (g.kind === 'henotheism' ? 1 : 0) + (g.v.piety > 0.3 ? 0.5 : 0) + (g.organized ? 0.6 : 0),
    ['esotericism']),
  T('sun_worship', 'Sun Worship', '☀', 'Light is life; the faithful greet every dawn with song.',
    { foodYield: 0.06, popGrowth: 0.03, stability: 0.03 }, 'neutral',
    (g) => (dom(g, 'sun') ? 3.5 : 0.15) + 0.8 * g.env.desert),
  T('communal_feasts', 'Communal Feasts', '🍖', 'Shared tables bind the people to each other and to the gods.',
    { popGrowth: 0.05, stability: 0.05, unrest: -0.15, taxIncome: -0.03 }, 'open',
    (g) => 0.5 + 1.5 * pos(g.v.collectivism) + eth(g, 'communal'),
    ['asceticism']),
  T('sacred_groves', 'Sacred Groves', '🌳', 'Certain woods are holy ground, never to be felled.',
    { foodYield: 0.04, health: 0.05, conversionResist: 0.04 }, 'neutral',
    (g) => 0.2 + 4 * g.env.forest + (g.kind === 'animism' ? 1 : 0)),
  T('monasticism', 'Monasticism', '🏛', 'Communities of the devout keep learning and prayer alive.',
    { techSpeed: 0.08, taxIncome: -0.05, piety: 0.08, buildSpeed: 0.03 }, 'order',
    (g) => (g.era >= 1 ? 0.3 + (g.kind === 'philosophy' ? 2 : 0) + eth(g, 'scholarly') : 0.04)),
  T('pilgrimage', 'Pilgrimage', '🥾', 'Every believer must once walk to the holy places.',
    { tradeIncome: 0.08, prestige: 0.04, conversionPower: 0.04, fervor: 0.04 }, 'neutral',
    (g) => 0.5 + (g.era >= 1 ? 0.4 : 0) + (g.organized ? 0.6 : 0)),
  T('divine_law', 'Divine Law', '📜', 'The gods have handed down law, and law is above kings.',
    { stability: 0.1, legitimacy: 0.06, unrest: -0.2, techSpeed: -0.03 }, 'order',
    (g) => 0.2 + 1.2 * pos(g.v.hierarchy) + (g.kind === 'monotheism' ? 1.2 : 0) + (g.organized ? 0.6 : 0)),
  T('mysticism', 'Mysticism', '✨', 'Truth is met in vision, not in argument.',
    { fervor: 0.08, health: 0.03, piety: 0.08, stability: -0.02 }, 'zeal',
    (g) => 0.5 + 1.2 * eth(g, 'spiritual') + (g.kind === 'mystery_cult' ? 2 : 0) + (g.kind === 'philosophy' ? 0.5 : 0)),
  T('syncretism', 'Syncretism', '☯', 'Other peoples\' gods are the same gods wearing other names.',
    { conversionPower: 0.06, assimilationPower: 0.06, unrest: -0.15, conversionResist: -0.08, fervor: -0.04 }, 'open',
    (g) => 0.3 + 1.6 * neg(g.v.xenophobia) + eth(g, 'mercantile') + (g.kind === 'polytheism' ? 0.4 : 0),
    ['purity_laws', 'esotericism', 'holy_warriors']),
  T('iconoclasm', 'Iconoclasm', '🔨', 'No image can hold the divine; idols are cast down.',
    { buildSpeed: -0.05, taxIncome: 0.04, techSpeed: 0.06, conversionResist: 0.05, unrest: 0.1 }, 'zeal',
    (g) => 0.12 + (g.kind === 'monotheism' ? 1 : 0) + (g.kind === 'philosophy' ? 0.3 : 0),
    ['sacred_craft']),
  T('esotericism', 'Esotericism', '🗝', 'Hidden truths are shared only with the initiated.',
    { techSpeed: 0.1, conversionPower: -0.1, conversionResist: 0.1, prestige: 0.03 }, 'neutral',
    (g) => 0.1 + (g.kind === 'mystery_cult' ? 3 : 0) + 0.6 * eth(g, 'scholarly'),
    ['proselytizers', 'syncretism']),
  T('almsgiving', 'Almsgiving', '🤲', 'The faithful feed the poor, and so are fed in turn.',
    { unrest: -0.25, taxIncome: -0.06, popGrowth: 0.03, piety: 0.05, health: 0.03 }, 'order',
    (g) => 0.3 + 1.2 * pos(g.v.collectivism) + (g.era >= 1 ? 0.4 : 0)),
  T('fertility_rites', 'Fertility Rites', '🌾', 'Seasonal rites ensure that womb and field alike bear fruit.',
    { popGrowth: 0.1, fertility: 0.12, foodYield: 0.03 }, 'neutral',
    (g) => 0.5 + 2 * g.env.farm + dom(g, 'harvest', 'love', 'earth')),
  T('sky_burial', 'Sky Burial', '🦅', 'The dead are given to the open sky and its birds.',
    { health: 0.06, armyMorale: 0.04, expansionDesire: 0.05 }, 'neutral',
    (g) => 0.15 + 2.5 * g.env.mountain + 2 * g.env.steppe + 1.5 * eth(g, 'nomadic')),
  T('sea_blessing', 'Sea Blessing', '⚓', 'Priests bless every ship and net that leaves the shore.',
    { navalRange: 0.15, tradeIncome: 0.07, foodYield: 0.03 }, 'neutral',
    (g) => (g.env.water < 0.05 && !dom(g, 'sea') ? 0.02 : 0.3 + 4 * g.env.water + 2 * eth(g, 'seafaring') + 2 * dom(g, 'sea'))),
  T('tolerance_of_strangers', 'Tolerance of Strangers', '🕊', 'The stranger at the door may be a god in disguise.',
    { tradeIncome: 0.1, conversionResist: -0.1, assimilationPower: 0.06, unrest: -0.1 }, 'open',
    (g) => 0.3 + 1.5 * neg(g.v.xenophobia) + eth(g, 'mercantile'),
    ['purity_laws', 'holy_warriors']),
  T('purity_laws', 'Purity Laws', '🧂', 'Strict rules of cleanliness keep the faithful apart from the unclean.',
    { conversionResist: 0.12, assimilationResist: 0.1, tradeIncome: -0.06, unrest: 0.1, health: 0.03 }, 'zeal',
    (g) => 0.15 + 1.5 * pos(g.v.xenophobia) + 1.2 * pos(g.v.tradition),
    ['syncretism', 'tolerance_of_strangers']),
  T('martyrdom', 'Cult of Martyrs', '🩸', 'Those who die for the faith are saints; persecution only feeds it.',
    { fervor: 0.12, armyMorale: 0.08, conversionResist: 0.08, popGrowth: -0.02 }, 'zeal',
    (g) => 0.15 + (g.kind === 'monotheism' ? 1 : 0) + pos(g.v.piety)),
  T('astrology', 'Astrology', '⭐', 'The wheeling stars write the fates of men.',
    { techSpeed: 0.06, foodYield: 0.04, prestige: 0.03 }, 'order',
    (g) => 0.3 + (g.era >= 1 ? 0.5 : 0) + 0.8 * dom(g, 'moon', 'sun', 'fate', 'night') + eth(g, 'scholarly')),
  T('sacred_scripture', 'Sacred Scripture', '📖', 'The faith is a Book, and the Book is law.',
    { techSpeed: 0.08, conversionPower: 0.08, stability: 0.04, legitimacy: 0.03 }, 'order',
    (g) => (g.era >= 2 ? 0.6 + (g.organized ? 2 : 0) : 0.02)),
  T('ecstatic_rites', 'Ecstatic Rites', '🥁', 'Drums, dance and drink carry the faithful into the arms of the gods.',
    { fervor: 0.1, health: -0.02, armyMorale: 0.05, unrest: -0.1, piety: 0.06 }, 'zeal',
    (g) => 0.3 + eth(g, 'spiritual') + (g.kind === 'animism' ? 1 : 0) + 0.6 * dom(g, 'love', 'wine', 'beasts'),
    ['asceticism']),
  T('hermits', 'Holy Hermits', '🏔', 'The wise withdraw to wild places and return with answers.',
    { piety: 0.1, expansionDesire: 0.05, techSpeed: 0.03, conversionResist: 0.04, popGrowth: -0.03 }, 'zeal',
    (g) => 0.2 + 0.8 * eth(g, 'stoic') + (g.kind === 'philosophy' ? 1 : 0) + 0.6 * g.env.cold),
  T('holy_warriors', 'Holy Warriors', '🛡', 'The faith has a sword, and it is drawn in the god\'s name.',
    { warDesire: 0.12, armyQuality: 0.06, armyMorale: 0.1, conversionPower: 0.08, expansionDesire: 0.06, conversionResist: 0.04 }, 'zeal',
    (g) => (is(g, 'animism', 'pantheism', 'philosophy') ? 0.05 : 0.1 + 1.5 * pos(g.v.militarism) + (is(g, 'monotheism', 'henotheism') ? 0.8 : 0)),
    ['pacifism', 'tolerance_of_strangers', 'syncretism']),
  T('veneration_of_nature', 'Veneration of Nature', '🍃', 'Mountain, river and beast are kin, not property.',
    { foodYield: 0.06, health: 0.04, buildSpeed: -0.04, popGrowth: 0.02 }, 'neutral',
    (g) => (is(g, 'animism', 'pantheism') ? 3 : 0.3 + 2 * g.env.forest)),
  T('sacred_craft', 'Sacred Craft', '🔧', 'To make a thing well is to pray.',
    { buildSpeed: 0.08, techSpeed: 0.05, tradeIncome: 0.04 }, 'open',
    (g) => 0.3 + 2 * dom(g, 'craft', 'fire') + 0.8 * eth(g, 'mercantile'),
    ['iconoclasm']),
  T('oracles', 'Oracles', '🔮', 'Seers speak for the gods, and no ruler acts without them.',
    { prestige: 0.06, legitimacy: 0.05, warDesire: -0.03, conversionPower: 0.03 }, 'order',
    (g) => 0.3 + 1.5 * dom(g, 'fate', 'wisdom') + (g.kind === 'polytheism' ? 0.6 : 0) + (g.kind === 'mystery_cult' ? 1 : 0)),
  T('law_of_hospitality', 'Law of Hospitality', '🏕', 'A guest is sacred for three days and three nights.',
    { tradeIncome: 0.06, conversionResist: -0.03, unrest: -0.1, expansionDesire: 0.04 }, 'open',
    (g) => 0.3 + 1.5 * eth(g, 'nomadic') + 0.5 * eth(g, 'mercantile')),
];

export const TENET_BY_ID: Record<string, TenetDef> = Object.fromEntries(TENETS.map((t) => [t.id, t]));

export function tenetsConflict(a: string, b: string): boolean {
  return !!(TENET_BY_ID[a]?.excludes?.includes(b) || TENET_BY_ID[b]?.excludes?.includes(a));
}

// ---------------------------------------------------------------------------
// Kinds
// ---------------------------------------------------------------------------

export const KIND_INFO: Record<ReligionKind, InfoEntry & { effects: Effects }> = {
  animism: { id: 'animism', name: 'Animism', icon: '🌿', desc: 'The world is alive with spirits of stone, tree and river.', effects: { foodYield: 0.02, health: 0.02 } },
  ancestor_worship: { id: 'ancestor_worship', name: 'Ancestor Worship', icon: '⚱', desc: 'The honoured dead guide and judge the living.', effects: { stability: 0.03 } },
  polytheism: { id: 'polytheism', name: 'Polytheism', icon: '🏺', desc: 'Many gods, each with a domain and a temper.', effects: { prestige: 0.02, tradeIncome: 0.02 } },
  henotheism: { id: 'henotheism', name: 'Henotheism', icon: '👑', desc: 'Many gods exist, but one is worshipped above all.', effects: { fervor: 0.03, conversionPower: 0.02 } },
  monotheism: { id: 'monotheism', name: 'Monotheism', icon: '☝', desc: 'There is one god, and no other.', effects: { stability: 0.03, conversionPower: 0.04, legitimacy: 0.03, conversionResist: 0.04 } },
  dualism: { id: 'dualism', name: 'Dualism', icon: '⚖', desc: 'Two great powers, light and shadow, contend for the world.', effects: { fervor: 0.03 } },
  pantheism: { id: 'pantheism', name: 'Pantheism', icon: '🌌', desc: 'The divine is the world itself, undivided.', effects: { health: 0.02, unrest: -0.05 } },
  philosophy: { id: 'philosophy', name: 'Philosophy', icon: '🧘', desc: 'A discipline of the mind more than a worship of gods.', effects: { techSpeed: 0.06, piety: -0.04 } },
  mystery_cult: { id: 'mystery_cult', name: 'Mystery Cult', icon: '🌒', desc: 'Secret rites reveal their truths only to the initiated.', effects: { conversionResist: 0.05, fervor: 0.05, conversionPower: -0.04 } },
};

export function kindInfo(kind: string): InfoEntry {
  return KIND_INFO[kind as ReligionKind] ?? { id: kind, name: String(kind || 'Unknown'), icon: '?', desc: 'An unknown kind of faith.' };
}

export function tenetInfo(id: string): InfoEntry {
  const t = TENET_BY_ID[id];
  if (!t) return { id, name: String(id || 'Unknown'), icon: '?', desc: 'An unrecorded tenet.' };
  return { id: t.id, name: t.name, desc: t.desc, icon: t.icon, tone: 'neutral' };
}

// ---------------------------------------------------------------------------
// Doctrine effects
// ---------------------------------------------------------------------------

const CLERGY_FX: Record<Doctrines['clergy'], Effects> = {
  none: {},
  shamans: { health: 0.02, fervor: 0.02 },
  priesthood: { stability: 0.04, taxIncome: 0.02, conversionPower: 0.04, techSpeed: 0.03 },
  monastic: { techSpeed: 0.05, taxIncome: -0.03, piety: 0.05 },
  theocratic: { legitimacy: 0.06, stability: 0.04, taxIncome: 0.04, techSpeed: -0.03 },
};
const HEAD_FX: Record<Doctrines['headOfFaith'], Effects> = {
  none: {},
  spiritual: { conversionPower: 0.05, stability: 0.03 },
  temporal: { legitimacy: 0.05, conversionPower: 0.03, unrest: 0.05 },
};
const AFTERLIFE_FX: Record<Doctrines['afterlife'], Effects> = {
  reincarnation: { unrest: -0.05, armyMorale: -0.02 },
  paradise: { armyMorale: 0.03 },
  ancestors: { stability: 0.02 },
  oblivion: { techSpeed: 0.03, piety: -0.04 },
  underworld: { fervor: 0.02 },
};
const SACRIFICE_FX: Record<Doctrines['sacrifice'], Effects> = {
  none: {},
  offerings: { fervor: 0.01 },
  animal: { fervor: 0.02 },
  human: { fervor: 0.06, health: -0.04, unrest: 0.1, tradeIncome: -0.04 },
};

function add(out: Record<string, number>, fx: Effects | undefined): void {
  if (!fx) return;
  for (const k in fx) out[k] += (fx as Record<string, number>)[k];
}

export const MOD_CAP = 0.5;

/** Full modifier table for a faith (every MOD_KEY present, finite, capped to +-MOD_CAP). */
export function computeEffects(r: Pick<Religion, 'tenets' | 'doctrines' | 'kind' | 'organized' | 'ext'>): Record<ModKey, number> {
  const out: Record<string, number> = {};
  for (const k of MOD_KEYS) out[k] = 0;
  for (const t of r.tenets) add(out, TENET_BY_ID[t]?.effects);
  const d = r.doctrines;
  add(out, KIND_INFO[r.kind]?.effects);
  add(out, CLERGY_FX[d.clergy]);
  add(out, HEAD_FX[d.headOfFaith]);
  add(out, AFTERLIFE_FX[d.afterlife]);
  add(out, SACRIFICE_FX[d.sacrifice]);
  out.conversionPower += 0.06 * d.proselytism;
  if (d.pluralism === 0) {
    out.conversionResist += 0.08;
    out.unrest += 0.15;
    out.assimilationResist += 0.04;
    out.tradeIncome -= 0.03;
  } else if (d.pluralism >= 2) {
    out.conversionResist -= 0.08;
    out.tradeIncome += 0.04;
    out.unrest -= 0.1;
  }
  if (d.holyWar) add(out, { warDesire: 0.08, armyMorale: 0.04, expansionDesire: 0.03 });
  if (d.marriage === 'polygamy') add(out, { fertility: 0.04, popGrowth: 0.02, stability: -0.02 });
  else if (d.marriage === 'monogamy') add(out, { stability: 0.02 });
  else add(out, { fertility: 0.02 });
  if (r.organized) add(out, { techSpeed: 0.03, stability: 0.03, conversionPower: 0.05, conversionResist: 0.05, taxIncome: 0.02 });
  if (r.ext?.favorState === 'devil') {
    out.conversionResist += 0.15;
    out.fervor += 0.05;
  } else if (r.ext?.favorState === 'venerate') {
    out.fervor += 0.05;
    out.prestige += 0.02;
  }
  for (const k of MOD_KEYS) {
    const v = out[k];
    out[k] = Number.isFinite(v) ? Math.max(-MOD_CAP, Math.min(MOD_CAP, v)) : 0;
  }
  return out as Record<ModKey, number>;
}

// ---------------------------------------------------------------------------
// Deity domains and epithets
// ---------------------------------------------------------------------------

/** Domains with a leaning of sex: +1 male, -1 female, 0 either. */
export const DOMAIN_SEX: Record<string, number> = {
  sun: 0.3, moon: -0.6, sea: 0, storm: 0.7, mountain: 0.6, harvest: -0.7, river: -0.5, hunt: 0.2, forest: -0.1,
  death: 0, war: 0.7, wisdom: 0, love: -0.7, trickery: 0.2, fire: 0.2, craft: 0.4, earth: -0.8, healing: -0.3,
  fate: -0.2, wind: 0.3, beasts: 0, night: -0.3, sky: 0.8, ancestors: 0,
};

export const EPITHETS: Record<string, string[]> = {
  sun: ['the Unconquered Sun', 'Bearer of the Dawn', 'Lord of the Golden Hour', 'the Burning Crown', 'Eye of the Day'],
  moon: ['Lady of the Silver Tide', 'the Pale Wanderer', 'Keeper of Nights', 'Mother of Dreams', 'Lantern of the Dead'],
  sea: ['Lord of the Drowned Halls', 'the Salt Mother', 'Shepherd of Whales', 'Master of Tides', 'the Deep Mother'],
  storm: ['the Thunder-Bearer', 'Rider of the Black Cloud', 'the Wrathful Sky', 'Breaker of Oaks', 'Lord of the Gale'],
  mountain: ['the Mountain Father', 'Throne beneath the Snow', 'Keeper of Stone Halls', 'the Unmoving', 'Hearth of the Deep Places'],
  harvest: ['Mother of Grain', 'the Golden Reaper', 'Giver of the Full Granary', 'Lady of the Furrow', 'the Bread-Bringer'],
  river: ['Mother of Rivers', 'the Flowing Lord', 'Lady of Slow Waters', 'the Silt-Giver', 'Keeper of Fords'],
  hunt: ['the Horned Hunter', 'Lord of Spears and Antlers', 'the Silent Arrow', 'Mistress of Beasts', 'the Tracker in the Dusk'],
  forest: ['the Green Lady', 'Father of Ten Thousand Trees', 'the Whispering Canopy', 'Warden of the Wildwood', 'the Antlered King'],
  death: ['the Pale Ferryman', 'Lady of Last Breaths', 'Keeper of the Quiet Gate', 'the Hollow King', 'Gatherer of Ashes'],
  war: ['the Red-Handed', 'Lord of Spears', 'Breaker of Shields', 'the Bannered Wrath', 'Drinker of Battles'],
  wisdom: ['the Lamp in the Dark', 'Keeper of Counted Things', 'the Patient Owl', 'Lady of the Written Word', 'Weigher of Truths'],
  love: ['Lady of Hearth and Bed', 'the Honeyed Flame', 'Mother of Many Kisses', 'the Binding Thread', 'the Joy-Bringer'],
  trickery: ['the Laughing Thief', 'Lord of Crossroads', 'the Many-Faced', 'Spinner of Little Lies', 'the Fox in the Granary'],
  fire: ['the Hearth-Flame', 'Lord of the Forge-Fire', 'the Dancing Ember', 'Mother of Embers', 'Tamer of Flame'],
  craft: ['the Maker of Hands', 'Lord of Anvil and Loom', 'the Patient Smith', 'Mistress of the Loom', 'Builder of Walls'],
  earth: ['the Mother Below', 'Lady of Deep Roots', 'the Breathing Ground', 'Mother Clay'],
  healing: ['the Gentle Hand', 'Lady of Salves', 'Stiller of Fevers', 'the Bone-Setter'],
  fate: ['the Weaver of Threads', 'Keeper of the Last Page', 'the Three-Faced Lady', 'the Unseen Hand'],
  wind: ['the Wandering Breath', 'Lord of the Four Roads of Air', 'the Voice in the Reeds'],
  beasts: ['Shepherd of Herds', 'the Great Bear', 'Lord of the Wild Herds', 'Mother of Wolves'],
  night: ['the Veiled Queen', 'Lord of Stars', 'Mother of Shadows'],
  sky: ['the Father Above', 'the Vault of Heaven', 'Lord of the Blue Hall'],
  ancestors: ['the First Mother', 'the First Father', 'Elder of All Elders'],
  watcher: ['the Watcher Above'],
};

export function epithetSex(e: string): 'm' | 'f' | 'n' {
  if (/\b(Mother|Lady|Mistress|Queen|Mothers)\b/.test(e)) return 'f';
  if (/\b(Father|Lord|King|Master|Hunter|Ferryman)\b/.test(e)) return 'm';
  return 'n';
}

/** Domains that make a good chief god of a henotheistic or monotheistic faith. */
export const CHIEF_DOMAINS: Record<string, number> = {
  sun: 3, sky: 3, storm: 2.5, wisdom: 2, war: 1.5, mountain: 1.5, harvest: 1.2, fate: 1, moon: 1, sea: 1, love: 0.6, death: 0.6,
};

export const NUMBER_WORDS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

// Faith naming: a template grammar with many patterns per kind and per reason for a break-away.
// Names are unique across every faith ever created and never stack the same qualifier twice.

import type { Rng } from '../core/rng';
import type { Religion, ReligionKind } from '../core/types';
import { NUMBER_WORDS } from './data';

export type NameReason = 'root' | 'schism' | 'heresy' | 'reformation';

export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const isVowel = (c: string): boolean => 'aeiouyAEIOUY'.includes(c);

export function demonym(stem: string, rng: Rng): string {
  const s = stem.replace(/[\s'-]/g, '');
  if (!s) return 'Faithful';
  const last = s[s.length - 1];
  if (last === 'i') return s;
  if (isVowel(last)) return s.slice(0, -1) + rng.pick(['ans', 'ites', 'ai']);
  return s + rng.pick(['i', 'ites', 'ans']);
}

export function ismOf(stem: string): string {
  const s = stem.replace(/[\s'-]/g, '').replace(/[aeiouy]+$/i, '');
  return cap(s || stem) + 'ism';
}
const istsOf = (stem: string): string => ismOf(stem).replace(/ism$/, 'ists');

// ---- vocabulary ----

const QUALS: Record<NameReason, string[]> = {
  root: ['Ancient', 'Elder', 'Hallowed', 'Eternal', 'Golden', 'Deep', 'First'],
  heresy: ['Unbound', 'Free', 'Radiant', 'Ashen', 'Burning', 'Hollow', 'Stern', 'Fierce', 'Wild', 'Unveiled', 'Crimson', 'Severed', 'Barefoot', 'Open-Handed', 'Iron'],
  reformation: ['Reformed', 'Renewed', 'New', 'Restored', 'Reborn', 'Purified', 'Higher', 'Enlightened', 'Second', 'Living'],
  schism: ['Orthodox', 'Lesser', 'Greater', 'Inner', 'Holy', 'Rightful', 'Steadfast', 'Humble', 'Lawful', 'Pure', 'True'],
};
const ALL_QUALS = new Set<string>([...Object.values(QUALS).flat(), 'Old', 'Pure', 'True', 'Northern', 'Southern', 'Eastern', 'Western', 'Unbound'].map((q) => q.toLowerCase()));

const NOUNS: Record<ReligionKind, string[]> = {
  animism: ['Old Ways', 'Spirit-Path', 'Spirit-Lore', 'Living Land', 'Wild Rite', 'Totem-Circle', 'Green Covenant', 'Stone-Speaking', 'Wind-Rite'],
  ancestor_worship: ['Ancestral Hearth', 'Father-Rite', 'Hearth-Fire', 'Bone-Rite', 'Grave-Keeping', 'Remembrance', 'Line of the Honoured', 'Elder-Rite'],
  polytheism: ['Pantheon', 'Temple Faith', 'Divine Court', 'Old Gods', 'Many-Gods Rite', 'Hall of Gods', 'Sacred Rite'],
  henotheism: ['High Cult', 'Throne-Faith', 'Exalted Rite', 'First-God Rite', 'Chief Cult'],
  monotheism: ['One Faith', 'Covenant', 'Creed', 'Revelation', 'Sole Rite', 'Doctrine'],
  dualism: ['Twofold Way', 'Balance', 'Concord of Powers', 'Two-Fold Creed', 'Great Contest'],
  pantheism: ['Great Weave', 'All-Breath', 'Living Whole', 'Deep Chorus', 'Unbroken Tapestry'],
  philosophy: ['Contemplation', 'Discipline', 'School', 'Stillness', 'Doctrine of Reason', 'Middle Way'],
  mystery_cult: ['Mysteries', 'Veiled Rite', 'Hidden Rite', 'Secret Rite', 'Initiation', 'Lodge Rite'],
};

const BODIES: Record<ReligionKind, string[]> = {
  animism: ['Circle', 'Fellowship', 'Kinship', 'Gathering'],
  ancestor_worship: ['House', 'Kinship', 'Hearth', 'Lineage', 'Brotherhood'],
  polytheism: ['Temple', 'Order', 'Brotherhood', 'Assembly', 'Priesthood'],
  henotheism: ['Order', 'Brotherhood', 'Temple', 'House', 'Congregation'],
  monotheism: ['Church', 'Congregation', 'Order', 'Communion', 'Assembly', 'Brotherhood'],
  dualism: ['Order', 'Concord', 'Fellowship', 'Assembly'],
  pantheism: ['Circle', 'Fellowship', 'Gathering'],
  philosophy: ['School', 'Order', 'Academy', 'Fellowship', 'Brotherhood'],
  mystery_cult: ['Lodge', 'Order', 'Brotherhood', 'Circle', 'Sodality'],
};

const TENET_WORDS: Record<string, [string, string]> = {
  warrior_cult: ['Martial', 'Spear'],
  pacifism: ['Gentle', 'Peace'],
  ancestor_veneration: ['Ancestral', 'Remembrance'],
  sacred_kingship: ['Crowned', 'Crown'],
  asceticism: ['Austere', 'Austerity'],
  ritual_sacrifice: ['Bloodied', 'Offering'],
  proselytizers: ['Wandering', 'Witness'],
  sun_worship: ['Sunlit', 'Dawn'],
  communal_feasts: ['Feasting', 'Feast'],
  sacred_groves: ['Green', 'Grove'],
  monasticism: ['Cloistered', 'Cloister'],
  pilgrimage: ['Pilgrim', 'Pilgrimage'],
  divine_law: ['Lawful', 'Law'],
  mysticism: ['Mystic', 'Vision'],
  syncretism: ['Open', 'Concord'],
  iconoclasm: ['Bare', 'Unmaking'],
  esotericism: ['Veiled', 'Secret'],
  almsgiving: ['Charitable', 'Alms'],
  fertility_rites: ['Fruitful', 'Harvest'],
  sky_burial: ['Skyward', 'Sky-Rite'],
  sea_blessing: ['Tidal', 'Tide'],
  tolerance_of_strangers: ['Welcoming', 'Welcome'],
  purity_laws: ['Spotless', 'Purity'],
  martyrdom: ['Martyred', 'Martyrs'],
  astrology: ['Starry', 'Stars'],
  sacred_scripture: ['Written', 'Book'],
  ecstatic_rites: ['Ecstatic', 'Ecstasy'],
  hermits: ['Solitary', 'Hermitage'],
  holy_warriors: ['Crusading', 'Sword'],
  veneration_of_nature: ['Verdant', 'Wild'],
  sacred_craft: ['Hammered', 'Craft'],
  oracles: ['Prophetic', 'Oracle'],
  law_of_hospitality: ['Hospitable', 'Hearth-Law'],
};

const CONCRETE = new Set([
  'warrior_cult', 'sacred_kingship', 'sun_worship', 'communal_feasts', 'sacred_groves', 'monasticism', 'hermits',
  'sacred_scripture', 'holy_warriors', 'oracles', 'sea_blessing', 'astrology', 'sacred_craft', 'proselytizers',
]);

// ---- templates ----

interface Tpl {
  t: string;
  a: string;
  w?: number;
}
const P = (t: string, a: string, w = 1): Tpl => ({ t, a, w });

const GENERIC_ROOT: Tpl[] = [
  P('The {X} of the {Wd}', '{Wd}'),
  P('The {Wd} {X}', '{Wd}'),
  P('{W} {X}', '{Wd}'),
  P('The {X} of {W}', '{Wd}'),
  P('The {Body} of {W}', '{Wd}'),
  P('The Children of {W}', 'Children of {W}', 0.6),
  P('The Way of the {Wd}', '{Wd}'),
  P('The Faith of the {Wd}', '{Wd}'),
  P('The {Pd} {X}', '{Pd}', 0.8),
  P('The {Q} {Wd}', '{Wd}', 0.5),
  P('The {X} of {P}', '{Pd}', 0.7),
  P('The Old Faith of {P}', '{Pd}', 0.4),
];

const ROOT_BY_KIND: Record<ReligionKind, Tpl[]> = {
  animism: [P('The Spirit-Kin of {W}', '{Wd}'), P('The Green Rite of {P}', '{Pd}'), P('{W} Spirit-Lore', '{Wd}')],
  ancestor_worship: [P('The Line of {W}', '{Wd}'), P('The Remembered Ones of {W}', '{Wd}'), P('The House of the Fathers of {W}', '{Wd}')],
  polytheism: [
    P('The Court of {C}', '{Cd}'),
    P('The {W} Pantheon', '{Wd}'),
    P('Gods of the {Wd}', '{Wd}'),
    P('The Path of the {N}', '{Wd}'),
    P('The Hall of {N}', '{Wd}'),
    P('The Altars of {P}', '{Pd}'),
    P('The Pantheon of {C}', '{Cd}'),
  ],
  henotheism: [
    P('Cult of {C}', '{Cd}'),
    P('The Faith of {C}', '{Cd}'),
    P('The Highseat of {C}', '{Cd}'),
    P('The House of {C}', '{Cd}'),
    P('The Primacy of {C}', '{Cd}'),
    P('The Throne of {C}', '{Cd}'),
  ],
  monotheism: [
    P('{Cism}', '{Cist}', 1.4),
    P('The Faith of {C}', '{Cd}'),
    P('The One Way of {C}', '{Cd}'),
    P('The Covenant of {C}', '{Cd}'),
    P('The Church of {C}', '{Cd}'),
    P('The Assembly of {C}', '{Cd}'),
    P('The Creed of the One of {W}', '{Wd}'),
  ],
  dualism: [
    P('The Balance of {C} and {C2}', '{Cd}'),
    P('The Twofold Way of the {Wd}', '{Wd}'),
    P('The Two Powers of {W}', '{Wd}'),
    P('Concord of {C} and {C2}', '{Cd}'),
    P('The Light and the Shadow of {P}', '{Pd}'),
  ],
  pantheism: [P('The Living Whole of the {Wd}', '{Wd}'), P('The Great Weave of {P}', '{Pd}'), P('The All-Breath of the {Wd}', '{Wd}')],
  philosophy: [
    P('The Way of {W}', '{Wist}'),
    P('The School of {W}', '{Wd}'),
    P('The {W} Contemplation', '{Wd}'),
    P('{Wism}', '{Wist}', 1.4),
    P('The Garden of {W}', '{Wd}'),
    P('The Lyceum of {P}', '{Pd}'),
  ],
  mystery_cult: [
    P('The Mysteries of {C}', 'Initiates of {C}'),
    P('Cult of {C}', '{Cd}'),
    P('The Veiled Rite of {W}', '{Wd}'),
    P('The Lodge of {W}', '{Wd}'),
    P('The Hidden Rite of {C}', '{Cd}'),
  ],
};

const HERESY: Tpl[] = [
  P('The {Q} {X} of the {Wd}', '{Q} {Wd}'),
  P('The {Q} Path of {F}', '{Fd}'),
  P('The {Fd} Heresy', '{Fd}', 1.2),
  P('The Heresy of {F}', 'Followers of {F}'),
  P('{Fism}', '{Fist}', 1.2),
  P('The Followers of {F}', 'Followers of {F}'),
  P('The Disciples of {F}', 'Disciples of {F}'),
  P('The Revelation of {F}', '{Fd}'),
  P('The Order of {F}', '{Fd}'),
  P('The {T} Brethren', '{T} Brethren', 1.2),
  P('The {Tn} of {F}', '{Fd}'),
  P('The {Q} {Wd}', '{Q} {Wd}'),
  P('The {Pd} Dissent', '{Pd}'),
  P('The Fellowship of {TnA}', '{T} Fellows'),
  P('The Unbound of {P}', 'Unbound of {P}'),
  P('The {T} Way of {W}', '{Wd}'),
  P('The Cult of {F}', '{Fd}'),
  P('The Sons and Daughters of {F}', 'Children of {F}', 0.5),
];

const REFORM: Tpl[] = [
  P('The {Q} {X} of the {Wd}', '{Q} {Wd}'),
  P('The Covenant of {F}', 'Covenanters'),
  P('The Renewal of {F}', '{Fd}'),
  P('The Reformation of {F}', '{Fd}'),
  P('The Restoration of {W}', '{Wd}'),
  P('The {T} Reform', '{T} Reformers'),
  P('The Order of {TnA}', 'Brothers of {TnA}'),
  P('The Church of the {Q} {Wd}', '{Q} {Wd}'),
  P('The {Q} Faith of {P}', '{Pd}'),
  P('{Fism}', '{Fist}', 1.2),
  P('The Reforms of {F}', '{Fd}'),
  P('The Way of the {Q} {Wd}', '{Q} {Wd}'),
  P('The Covenant of {P}', '{Pd}'),
  P('The House of {F}', '{Fd}'),
];

const SCHISM: Tpl[] = [
  P('The {D} {X} of the {Wd}', '{D} {Wd}', 1.5),
  P('The {Pd} Communion', '{Pd}'),
  P('The Church of {P}', '{Pd}'),
  P('The {W} Communion', '{Wd}'),
  P('The {X} of {P}', '{Pd}'),
  P('The Rite of {P}', '{Pd}'),
  P('The Hearth of {F}', '{Fd}'),
  P('The Brotherhood of {P}', '{Pd}'),
  P('The See of {P}', '{Pd}'),
  P('The {Pd} Rite of the {Wd}', '{Pd}'),
  P('The Congregation of {P}', '{Pd}'),
  P('The {Q} {Wd} of {P}', '{Q} {Wd}'),
  P('The Children of {P}', 'Children of {P}', 0.6),
  P('The {D} {Body}', '{D} {Wd}'),
];

const NEW_KIND: Partial<Record<ReligionKind, Tpl[]>> = {
  monotheism: [
    P('{Cism}', '{Cist}', 1.5),
    P('The Faith of {C} Alone', '{Cd}'),
    P('The One Faith of {C}', '{Cd}'),
    P('The Covenant of {C}', '{Cd}'),
    P('The Revelation of {F}', '{Fd}'),
    P('{Fism}', '{Fist}'),
  ],
  henotheism: [
    P('The Exaltation of {C}', '{Cd}'),
    P('The Primacy of {C}', '{Cd}'),
    P('The Ascendancy of {C}', '{Cd}'),
    P('The {Cd} Highseat', '{Cd}'),
  ],
  philosophy: [
    P('The Way of {F}', '{Fist}'),
    P('{Fism}', '{Fist}', 1.4),
    P('The School of {F}', '{Fd}'),
    P('The Contemplation of {F}', '{Fd}'),
    P('The Stillness of {P}', '{Pd}'),
  ],
  dualism: [
    P('The Twofold Way of {F}', '{Fd}'),
    P('The Balance of {C} and {C2}', '{Cd}'),
    P('The Two Powers of {F}', '{Fd}'),
    P('Concord of {C} and {C2}', '{Cd}'),
  ],
  polytheism: [P('The Open Temple of {W}', '{Wd}'), P('The Pantheon of {P}', '{Pd}'), P('The Gods of {F}', '{Fd}')],
  mystery_cult: [P('The Mysteries of {F}', 'Initiates of {F}'), P('The Veiled Rite of {P}', '{Pd}'), P('The Lodge of {F}', '{Fd}')],
  pantheism: [P('The Living Whole of {F}', '{Fd}'), P('The Great Weave of {P}', '{Pd}')],
  ancestor_worship: [P('The Honoured Dead of {W}', '{Wd}'), P('The Hearth-Keepers of {P}', '{Pd}')],
  animism: [P('The Spirit-Kin of {P}', '{Pd}'), P('The Green Rite of {F}', '{Fd}')],
};

// ---- builder ----

export interface NameInput {
  kind: ReligionKind;
  reason: NameReason;
  stem: string;
  chief: string | null;
  second: string | null;
  deityCount: number;
  founder: string | null;
  place: string | null;
  tenets: string[];
  parent?: Religion;
  kindChanged: boolean;
  dir: string | null;
}

function qualCount(name: string): number {
  let n = 0;
  for (const w of name.toLowerCase().split(/[\s]+/)) if (ALL_QUALS.has(w)) n++;
  return n;
}
function wordSet(name: string): Set<string> {
  return new Set(name.toLowerCase().split(/[\s]+/));
}

export function takenNames(all: Iterable<Religion>): Set<string> {
  const t = new Set<string>();
  for (const r of all) t.add(r.name.toLowerCase());
  return t;
}

export function buildName(rng: Rng, inp: NameInput, taken: Set<string>): { name: string; adherent: string } {
  const { kind, reason } = inp;
  const first = (s: string | null): string | null => (s ? s.split(/\s+/)[0] : null);
  const F = first(inp.founder);
  const C = inp.chief;
  const C2 = inp.second;
  const stem = inp.stem;
  const tenetPick = inp.tenets.filter((t) => TENET_WORDS[t]);
  const parentWords = inp.parent ? wordSet(inp.parent.name) : new Set<string>();

  const pool: Tpl[] = [];
  const add = (list: Tpl[], mul: number): void => {
    for (const t of list) pool.push({ ...t, w: (t.w ?? 1) * mul });
  };
  if (reason === 'root') {
    add(GENERIC_ROOT, 1);
    add(ROOT_BY_KIND[kind], 1.8);
  } else {
    if (inp.kindChanged && NEW_KIND[kind]) add(NEW_KIND[kind]!, 2.2);
    add(reason === 'heresy' ? HERESY : reason === 'reformation' ? REFORM : SCHISM, 2);
    add(GENERIC_ROOT.slice(0, 9), 0.5);
  }
  const weights = pool.map((p) => p.w ?? 1);

  let last: { name: string; adherent: string } | null = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const tpl = rng.weighted(pool, weights) ?? pool[0];
    const wd = demonym(stem, rng);
    const place = inp.place;
    const tid = tenetPick.length ? rng.pick(tenetPick) : null;
    const quals = QUALS[reason === 'root' ? 'root' : reason];
    const vals: Record<string, string | null> = {
      W: stem,
      Wd: wd,
      Wism: ismOf(stem),
      Wist: istsOf(stem),
      C,
      Cd: C ? demonym(C, rng) : null,
      Cism: C ? ismOf(C) : null,
      Cist: C ? istsOf(C) : null,
      C2,
      F,
      Fd: F ? demonym(F, rng) : null,
      Fism: F ? ismOf(F) : null,
      Fist: F ? istsOf(F) : null,
      P: place,
      Pd: place ? demonym(place, rng) : null,
      T: tid ? TENET_WORDS[tid][0] : null,
      Tn: tid ? TENET_WORDS[tid][1] : null,
      TnA: tid ? (CONCRETE.has(tid) ? `the ${TENET_WORDS[tid][1]}` : TENET_WORDS[tid][1]) : null,
      N: inp.deityCount >= 2 ? NUMBER_WORDS[Math.min(inp.deityCount, NUMBER_WORDS.length) - 1] : null,
      Q: rng.pick(quals),
      X: rng.pick(NOUNS[kind]),
      Body: rng.pick(BODIES[kind]),
      D: inp.dir,
    };
    let ok = true;
    const fill = (s: string): string =>
      s.replace(/\{(\w+)\}/g, (_m, k: string) => {
        const v = vals[k];
        if (v === null || v === undefined) {
          ok = false;
          return '';
        }
        return v;
      });
    const name = fill(tpl.t);
    const adherent = fill(tpl.a);
    if (!ok) continue;
    if (qualCount(name) > 1) continue;
    let clash = false;
    for (const w of wordSet(name)) if (ALL_QUALS.has(w) && parentWords.has(w)) clash = true;
    if (clash) continue;
    // never the same word twice in a row or the stem twice ("Pure Pure")
    const ws = name.toLowerCase().split(/\s+/);
    if (ws.some((w, i) => i > 0 && w === ws[i - 1])) continue;
    last = { name, adherent };
    if (!taken.has(name.toLowerCase())) return last;
  }
  // exhausted: disambiguate with a place or ordinal
  const base = last ?? { name: `The Faith of ${stem}`, adherent: demonym(stem, rng) };
  const tails = [inp.place, inp.founder ? first(inp.founder) : null, stem].filter((x): x is string => !!x);
  for (const t of tails) {
    const n = `${base.name} of ${t}`;
    if (!taken.has(n.toLowerCase()) && qualCount(n) <= 1) return { name: n, adherent: base.adherent };
  }
  for (let i = 2; i < 40; i++) {
    const n = `${base.name} ${['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][i - 2] ?? i}`;
    if (!taken.has(n.toLowerCase())) return { name: n, adherent: base.adherent };
  }
  return base;
}

/** Name for the parent side of a reformation ("Old Believers"), or null if it can't be made unique. */
export function oldBelieversName(rng: Rng, parent: Religion, stem: string, taken: Set<string>): { name: string; adherent: string } | null {
  if (qualCount(parent.name) > 0) return null;
  const base = parent.name.replace(/^the\s+/i, '');
  const opts: { name: string; adherent: string }[] = [
    { name: `The Old Believers of ${stem}`, adherent: 'Old Believers' },
    { name: `The Old ${base}`, adherent: `Old ${parent.adherent}` },
    { name: `The Ancient ${base}`, adherent: `Ancient ${parent.adherent}` },
    { name: `The Elder Rite of ${stem}`, adherent: `Elder ${parent.adherent}` },
    { name: `The Orthodox ${base}`, adherent: `Orthodox ${parent.adherent}` },
  ];
  const sh = rng.shuffle ? rng.shuffle(opts.slice()) : opts;
  for (const o of sh) if (!taken.has(o.name.toLowerCase()) && qualCount(o.name) <= 1) return o;
  return null;
}

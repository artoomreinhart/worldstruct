// Procedural languages: phonology archetypes, word generation, sound shifts, hybrids.
// A language is plain data (stored in culture.ext.lang) so it saves/loads with the world.

import type { Rng } from '../core/rng';

export interface Lang {
  arch: string;
  C: string[]; // consonant units (may be digraphs)
  Cw: number[];
  V: string[]; // vowel units
  Vw: number[];
  clusters: string[]; // word-initial clusters
  clusterRate: number;
  codas: string[]; // syllable-final consonants inside a word
  finals: string[]; // word-final consonants
  templates: string[]; // 'CV' 'CVc' 'V' 'Vc' (c = coda)
  harmony: boolean;
  apos: number; // chance of one apostrophe per multi-syllable word
  dbl: number; // chance of a doubled a/e/o nucleus
  gem: boolean; // doubled consonants allowed
  hiatus: boolean; // vowel-initial syllables inside words allowed
  mEnd: string[];
  fEnd: string[];
  placeSuf: string[];
  landSuf: string[];
  dynSuf: string[];
  deitySuf: string[];
  ethnoSuf: string[];
  ethnoStem: string;
  shifts: string[]; // human-readable log of sound shifts applied
}

export interface Pool {
  m: string[];
  f: string[];
  p: string[]; // place/word stems
}

export const POOL_SIZE = 40;
const STOPS = 'ptkbdgcq';
const SONOR = 'rlnmw';
const VOWELS = 'aeiouy';

// ---------------------------------------------------------------------------
// archetypes
// ---------------------------------------------------------------------------

interface ArchDef {
  id: string;
  C: string;
  V: string;
  clusters: string;
  rate: number;
  codas: string;
  finals: string;
  tpl: string;
  m: string;
  f: string;
  place: string;
  land: string;
  dyn: string;
  deity: string;
  ethno: string;
  harmony?: boolean;
  apos?: number;
  dbl?: number;
  gem?: boolean;
  hiatus?: boolean;
  /** climate tags that make this archetype more likely at the origin */
  tags: string[];
}

export const ARCHS: ArchDef[] = [
  {
    id: 'steppe',
    C: 'k:3 kh:2 g:2 t:2 d:1 b:2 z:2 r:2 m:2 n:2 s:1 sh:1 j:1 y:1',
    V: 'a:3 o:3 u:3 e:1 i:1',
    clusters: '', rate: 0, codas: 'r n k m z l', finals: 'k n r l m z t g',
    tpl: 'CVc CVc CV CVc', harmony: true,
    m: 'bek gai tai kul tuk dar mur', f: 'gul ra ma yan lun sha',
    place: 'tau sar kent kul dag ak', land: 'stan ia an ey', dyn: 'ogh ay ul uk', deity: 'tay ur gan ak', ethno: 'uk ay ur gh',
    tags: ['steppe', 'cold'],
  },
  {
    id: 'flowing',
    C: 'l:4 n:3 r:2 m:2 s:2 v:2 th:1 f:1 y:2 w:1 d:1 h:1',
    V: 'a:3 e:3 i:3 o:2 u:1 ae:1 ia:1 ei:1 io:1',
    clusters: '', rate: 0, codas: 'n r l s', finals: 'n l s r th', hiatus: true,
    tpl: 'CV CV CV CVc V',
    m: 'ion ael ian eron iel andir orin', f: 'ia iel wen ara ienne ina elle',
    place: 'ael eth ien indor alis iel oris', land: 'ia ael andor ien allen', dyn: 'ion iel ethar ar', deity: 'iel ael ira eth ion', ethno: 'ai ae ien ari',
    tags: ['forest', 'temperate'],
  },
  {
    id: 'latin',
    C: 't:3 c:3 v:2 l:3 r:3 n:3 s:3 m:2 d:2 p:2 f:1 b:1 g:1',
    V: 'a:3 e:3 i:3 o:3 u:2',
    clusters: 'tr pr cr st fl br gr pl', rate: 0.22, codas: 'n r s l m t', finals: 's n r m x',
    tpl: 'CV CV CVc CV',
    m: 'ius us ilius anus ator inus orius entius', f: 'ia illa ina a ena ora',
    place: 'ium ia polis ona um ara', land: 'ia ium ara onia', dyn: 'ii ia ani enses', deity: 'us a ia ura', ethno: 'ani enses ii ici',
    tags: ['temperate', 'coast'],
  },
  {
    id: 'desert',
    C: 'h:3 kh:2 q:1 z:2 b:2 d:2 m:3 r:3 s:3 t:2 l:3 n:2 j:1 f:1 sh:1',
    V: 'a:5 i:3 u:3 e:1', dbl: 0.15,
    clusters: '', rate: 0, codas: 'r l m n s b d t z', finals: 'm n r d b l h t s',
    tpl: 'CVc CV CVc CVc',
    m: 'an im ud ir ar in id ab', f: 'a ah at ira una ala',
    place: 'abad kesh dar mur ar sar', land: 'stan ar ia aym', dyn: 'id ani ayd zai', deity: 'ul at ir an ush', ethno: 'ai im ani ud',
    tags: ['desert', 'hot'],
  },
  {
    id: 'eastern',
    C: 'sh:2 zh:1 ch:2 j:2 n:3 m:3 g:2 k:2 t:1 l:2 r:1 h:2 y:2 w:2 b:1 d:1',
    V: 'a:4 i:3 u:3 o:3 e:2 ao:1 ei:1 ia:1', harmony: false,
    clusters: '', rate: 0, codas: 'n ng', finals: 'n ng n ng m',
    tpl: 'CV CV CVc CV',
    m: 'an ong iang ui ao en ang', f: 'ei ya ling mi nu',
    place: 'ngan shen wan hai chon gao', land: 'han ia ang shu', dyn: 'ang ei un ao', deity: 'ang ei ao shi', ethno: 'han ei ang ao',
    tags: ['temperate', 'river'],
  },
  {
    id: 'nordic',
    C: 'r:3 s:2 h:2 k:2 g:2 b:1 d:2 v:3 f:2 l:3 n:3 th:1 t:2 m:1 j:1',
    V: 'a:3 e:2 o:3 i:2 u:1 y:1',
    clusters: 'sk st br hr fr gr sv tr kl', rate: 0.35, codas: 'r l n d k g s f', finals: 'r n d k lf ld rn',
    tpl: 'CVc CVc CV CVc',
    m: 'olf ar vald mund orn ulf gar', f: 'hild a dis run vig ny',
    place: 'vik heim by holt stad nes', land: 'land mark heim ia', dyn: 'ing sson ung ar', deity: 'ir nir ar ul', ethno: 'ing ar sk mar',
    tags: ['cold', 'forest', 'coast'],
  },
  {
    id: 'jungle',
    C: 'k:3 t:2 x:2 tz:1 ch:2 m:3 n:3 p:2 l:2 y:2 h:2 q:1',
    V: 'a:4 e:2 i:2 o:2 u:3', apos: 0.14, dbl: 0.12,
    clusters: '', rate: 0, codas: 'n l k x m', finals: 'l n k x m h',
    tpl: 'CV CV CVc CV',
    m: 'tal pan kan ox icu uk', f: 'xoch ita la ixa mi ala',
    place: 'tlan pan chan kuh nal xil', land: 'lan ica pan ia', dyn: 'tzin ix kan ek', deity: 'tli kan cuh xiu', ethno: 'ec ca ik ol',
    tags: ['jungle', 'hot'],
  },
  {
    id: 'celtic',
    C: 'b:2 d:2 g:2 m:3 n:3 r:3 l:3 s:2 c:2 f:1 dh:1 gh:1 th:1 w:2 y:1',
    V: 'a:3 e:3 i:2 o:3 u:1 ae:2 ei:1 ou:1 y:1',
    clusters: 'br dr gr cl cr tr bl gl', rate: 0.3, codas: 'n r l th s ch', finals: 'n r l th d s',
    tpl: 'CV CVc CVc CV',
    m: 'an wyn ec ach ain og', f: 'wen a eth en ys ina',
    place: 'dyn ton bryn mere combe ley', land: 'ia wyn land ac', dyn: 'ach ing ain og', deity: 'ona ain eth og', ethno: 'ae ic ach on',
    tags: ['temperate', 'forest', 'coast'],
  },
  {
    id: 'slavic',
    C: 's:3 z:2 sh:2 zh:2 v:3 r:3 l:2 n:3 m:2 d:2 t:2 k:2 p:2 b:2 j:1 ch:2 h:1',
    V: 'a:4 o:3 e:3 i:3 u:2',
    clusters: 'st zv vr pr sl sv kr br zd vl', rate: 0.4, codas: 'r l n v s k m d', finals: 'v k n m s l r d',
    tpl: 'CVc CV CVc CV',
    m: 'slav mir ov imir ek ko an', f: 'ka ina ova mila ya na',
    place: 'grad sk ovo ovka gor ets', land: 'ia ovia ska yar', dyn: 'ov ich ski in', deity: 'og ev ika un', ethno: 'ov ci ani ichi',
    tags: ['temperate', 'cold'],
  },
  {
    id: 'island',
    C: 'k:3 m:3 n:3 p:2 t:3 l:3 h:3 w:2 v:1 ng:1',
    V: 'a:4 e:2 i:3 o:3 u:3', apos: 0.12, hiatus: true,
    clusters: '', rate: 0, codas: '', finals: '',
    tpl: 'CV CV CV V',
    m: 'ko nu lo ano ahu', f: 'ia na lani mea hi',
    place: 'nui motu ahi pa lua ika', land: 'iki ua ia mea', dyn: 'ua ani o ahe', deity: 'ua ane ahu oa', ethno: 'ani ua oi eka',
    tags: ['coast', 'hot', 'jungle'],
  },
  {
    id: 'harsh',
    C: 'k:3 g:3 t:2 d:2 r:3 z:1 m:2 n:2 v:2 s:1 kh:1 b:1 h:1',
    V: 'a:3 o:2 u:2 e:1 i:1',
    clusters: 'tr kr gr dr sk zd br kv', rate: 0.5, codas: 'r k g n z d m', finals: 'r k g n d m z rk rd nd rg',
    tpl: 'CVc CVc CV CVc Vc',
    m: 'gar dur mund rik vald gorm bran', f: 'dra ka gerd vra ra na',
    place: 'gard holm dun burg vor krag', land: 'mark land gard ia', dyn: 'ing sar ar ung', deity: 'gor thar dur ak', ethno: 'ar ik un og',
    tags: ['mountain', 'cold'],
  },
];

const wp = (s: string): [string[], number[]] => {
  const a = s.trim().split(/\s+/).filter(Boolean).map((t) => t.split(':'));
  return [a.map((x) => x[0]), a.map((x) => +(x[1] ?? 1))];
};
const sp = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean);

// ---------------------------------------------------------------------------
// word assembly helpers
// ---------------------------------------------------------------------------

const isV = (ch: string): boolean => VOWELS.includes(ch);

function pickV(l: Lang, rng: Rng, group: string): string {
  let idx: number[] = l.V.map((_, i) => i);
  if (l.harmony && group) {
    const re = group === 'b' ? /^[aou]+$/ : /^[eiy]+$/;
    const f = idx.filter((i) => re.test(l.V[i]));
    if (f.length) idx = f;
  }
  const pick = rng.weighted(idx, idx.map((i) => l.Vw[i])) ?? idx[0];
  return l.V[pick];
}
const pickC = (l: Lang, rng: Rng): string => rng.weighted(l.C, l.Cw) ?? l.C[0];

function badJoin(c1: string, c2: string, l: Lang): boolean {
  if (!c1 || !c2) return false;
  const a = c1[c1.length - 1];
  const b = c2[0];
  if (a === b) return !l.gem;
  if (STOPS.includes(a) && STOPS.includes(b)) return true;
  if (SONOR.includes(a) && SONOR.includes(b)) return true;
  if ((a === 'h' || b === 'h') && c1.length === 1 && c2.length === 1) return true;
  return false;
}

/** Normalise a raw string into a pronounceable word. */
export function tidy(raw: string, l?: Pick<Lang, 'gem' | 'dbl'>): string {
  let w = raw.toLowerCase().replace(/[^a-z']/g, '');
  w = w.replace(/'+/g, "'").replace(/^'|'$/g, '');
  const ai = w.indexOf("'");
  if (ai >= 0) w = w.slice(0, ai + 1) + w.slice(ai + 1).replace(/'/g, '');
  w = w.replace(/([^aeiouy'])\1+/g, (_m, c: string) => (l?.gem ? c + c : c));
  w = w.replace(/([aeiouy])\1+/g, (_m, c: string) => (l?.dbl && 'aeo'.includes(c) ? c + c : c));
  w = w.replace(/hh+/g, 'h');
  for (let g = 0; g < 8; g++) {
    const m = /[aeiouy]{3,}/.exec(w);
    if (!m) break;
    w = w.slice(0, m.index + 2) + w.slice(m.index + 3);
  }
  for (let g = 0; g < 8; g++) {
    const m = /[^aeiouy']{4,}/.exec(w);
    if (!m) break;
    w = w.slice(0, m.index + 2) + w.slice(m.index + 3);
  }
  w = w.replace(/([^aeiouy'])\1+/g, (_m, c: string) => (l?.gem ? c + c : c));
  return w;
}

/** Concatenate two morphemes with junction repair. */
export function join(a: string, b: string, l?: Pick<Lang, 'gem' | 'dbl'>): string {
  if (!a) return tidy(b, l);
  if (!b) return tidy(a, l);
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (isV(x[x.length - 1]) && isV(y[0])) {
    // drop the vowel of the stem unless that leaves nothing
    return tidy((x.length > 2 ? x.slice(0, -1) : x) + y, l);
  }
  const la = x[x.length - 1];
  if (!isV(la) && !isV(y[0]) && la !== y[0]) {
    if ((STOPS.includes(la) && STOPS.includes(y[0])) || (SONOR.includes(la) && SONOR.includes(y[0]))) {
      return tidy((x.length > 2 ? x.slice(0, -1) : x) + y, l);
    }
  }
  return tidy(x + y, l);
}

export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** A pronounceable lower-case stem of n syllables. */
export function genStem(l: Lang, rng: Rng, nsyl: number): string {
  const group = l.harmony ? (rng.chance(0.5) ? 'b' : 'f') : '';
  const parts: { o: string; n: string; c: string }[] = [];
  for (let i = 0; i < nsyl; i++) {
    const last = i === nsyl - 1;
    const tpl = rng.pick(l.templates);
    const hasOnset = tpl.startsWith('C') || (i > 0 && !l.hiatus);
    let o = '';
    if (hasOnset) {
      o = i === 0 && l.clusters.length && rng.chance(l.clusterRate) ? rng.pick(l.clusters) : pickC(l, rng);
    }
    let n = pickV(l, rng, group);
    if (l.dbl > 0 && /^[aeo]$/.test(n) && rng.chance(l.dbl)) n += n;
    let c = '';
    if (tpl.endsWith('c')) {
      const src = last ? l.finals : l.codas;
      if (src.length) c = rng.pick(src);
    }
    const prev = parts[i - 1];
    if (prev && prev.c && o && badJoin(prev.c, o, l)) prev.c = '';
    // consonant-final syllable directly followed by a vowel-initial one is fine; vowel+vowel handled by tidy
    parts.push({ o, n, c });
  }
  let out = '';
  let aposDone = !(l.apos > 0 && nsyl > 1 && rng.chance(l.apos));
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!aposDone && i > 0 && !parts[i - 1].c && p.o) {
      out += "'";
      aposDone = true;
    }
    out += p.o + p.n + p.c;
  }
  return tidy(out, l);
}

const hw = (rng: Rng, arr: string[]): string => {
  // harmonic weighting: earlier entries are the culture's favourites
  let tot = 0;
  for (let i = 0; i < arr.length; i++) tot += 1 / (i + 1);
  let r = rng.next() * tot;
  for (let i = 0; i < arr.length; i++) {
    r -= 1 / (i + 1);
    if (r < 0) return arr[i];
  }
  return arr[arr.length - 1];
};

/** A fresh ending/suffix morpheme in the language's style. */
function genMorph(l: Lang, rng: Rng, kind: 'm' | 'f' | 'place' | 'land'): string {
  const vowels = l.V.filter((v) => v.length === 1);
  const v = rng.pick(vowels.length ? vowels : l.V);
  const fin = l.finals.length ? l.finals : l.codas;
  switch (kind) {
    case 'm':
      return tidy((rng.chance(0.55) ? pickC(l, rng) : '') + v + (fin.length ? rng.pick(fin) : 'n'), l);
    case 'f':
      return tidy(pickC(l, rng) + v + (rng.chance(0.4) ? pickC(l, rng) + rng.pick(['a', 'e', 'i'].filter((x) => l.V.includes(x)).concat(['a'])) : ''), l);
    case 'place':
      return tidy(pickC(l, rng) + v + (fin.length && rng.chance(0.7) ? rng.pick(fin) : ''), l);
    default:
      return tidy(rng.pick(vowels.length ? vowels : l.V) + (l.finals.length && rng.chance(0.5) ? rng.pick(l.finals) : '') + 'a', l);
  }
}

// ---------------------------------------------------------------------------
// language construction
// ---------------------------------------------------------------------------

/** Pick an archetype id, favouring climate tags and not-yet-used archetypes. */
export function pickArch(rng: Rng, tags: string[], used: Record<string, number>): string {
  const w = ARCHS.map((a) => {
    let x = 1 / (1 + (used[a.id] ?? 0) * 4);
    for (const t of tags) if (a.tags.includes(t)) x *= 2.2;
    return x;
  });
  return rng.weighted(ARCHS, w)?.id ?? ARCHS[0].id;
}

function pickN(rng: Rng, arr: string[], n: number): string[] {
  // keep the first entry with high probability (the "favourite"), sample the rest
  const rest = rng.shuffle(arr.slice(1));
  const first = rng.chance(0.8) ? [arr[0]] : [];
  return first.concat(rest).slice(0, n).concat(first.length ? [] : []);
}

export function makeLang(rng: Rng, archId: string): Lang {
  const d = ARCHS.find((a) => a.id === archId) ?? ARCHS[0];
  let [C, Cw] = wp(d.C);
  Cw = Cw.map((x) => x * rng.range(0.5, 1.6));
  // drop some consonants but keep a healthy inventory
  const keepC: number[] = [];
  for (let i = 0; i < C.length; i++) if (!(C.length > 9 && rng.chance(0.22))) keepC.push(i);
  while (keepC.length < Math.min(7, C.length)) {
    const i = rng.int(0, C.length - 1);
    if (!keepC.includes(i)) keepC.push(i);
  }
  const [V0, Vw0] = wp(d.V);
  let keepV = V0.map((_, i) => i);
  if (V0.length > 5 && !d.harmony && rng.chance(0.35)) {
    const drop = rng.int(3, V0.length - 1); // never drops the primary vowels
    keepV = keepV.filter((i) => i !== drop);
  }
  const l: Lang = {
    arch: d.id,
    C: keepC.map((i) => C[i]),
    Cw: keepC.map((i) => Cw[i]),
    V: keepV.map((i) => V0[i]),
    Vw: keepV.map((i) => Vw0[i] * rng.range(0.6, 1.5)),
    clusters: sp(d.clusters),
    clusterRate: d.rate * rng.range(0.7, 1.3),
    codas: sp(d.codas),
    finals: sp(d.finals),
    templates: sp(d.tpl),
    harmony: !!d.harmony,
    apos: d.apos ?? 0,
    dbl: d.dbl ?? 0,
    gem: !!d.gem,
    hiatus: !!d.hiatus,
    mEnd: pickN(rng, sp(d.m), 5),
    fEnd: pickN(rng, sp(d.f), 4),
    placeSuf: pickN(rng, sp(d.place), 4),
    landSuf: pickN(rng, sp(d.land), 3),
    dynSuf: pickN(rng, sp(d.dyn), 3),
    deitySuf: pickN(rng, sp(d.deity), 3),
    ethnoSuf: pickN(rng, sp(d.ethno), 3),
    ethnoStem: '',
    shifts: [],
  };
  // each language gets a couple of idiosyncratic endings of its own
  if (rng.chance(0.6)) l.mEnd.splice(rng.int(1, l.mEnd.length), 0, genMorph(l, rng, 'm'));
  if (rng.chance(0.6)) l.fEnd.splice(rng.int(1, l.fEnd.length), 0, genMorph(l, rng, 'f'));
  if (rng.chance(0.5)) l.placeSuf.splice(rng.int(1, l.placeSuf.length), 0, genMorph(l, rng, 'place'));
  return l;
}

/** Regular sound changes. Each returns a replacement applied to every morpheme of the language. */
const SHIFTS: { name: string; re: RegExp; to: string }[] = [
  { name: 'k>ch', re: /k(?!h)/g, to: 'ch' },
  { name: 't>th', re: /t(?![hszl])/g, to: 'th' },
  { name: 'p>f', re: /p(?!h)/g, to: 'f' },
  { name: 'b>v', re: /b/g, to: 'v' },
  { name: 'g>gh', re: /g(?![hn])/g, to: 'gh' },
  { name: 'd>dh', re: /d(?!h)/g, to: 'dh' },
  { name: 's>sh', re: /s(?!h)/g, to: 'sh' },
  { name: 'kh>h', re: /kh/g, to: 'h' },
  { name: 'th>s', re: /th/g, to: 's' },
  { name: 'z>s', re: /z(?!h)/g, to: 's' },
  { name: 'v>w', re: /v/g, to: 'w' },
  { name: 'ch>sh', re: /ch/g, to: 'sh' },
  { name: 'sh>s', re: /sh/g, to: 's' },
  { name: 'a>o', re: /a(?![eiu])/g, to: 'o' },
  { name: 'e>i', re: /e(?![ai])/g, to: 'i' },
  { name: 'o>u', re: /o(?![ua])/g, to: 'u' },
  { name: 'u>o', re: /u(?![a])/g, to: 'o' },
  { name: 'i>e', re: /i(?![ao])/g, to: 'e' },
  { name: 'ai>ei', re: /ai/g, to: 'ei' },
  { name: 'l>r', re: /l/g, to: 'r' },
  { name: 'r>l', re: /r/g, to: 'l' },
  { name: 'm>n', re: /m/g, to: 'n' },
  { name: 'h>', re: /(?<![kstzcg])h(?=[aeiouy])/g, to: '' },
  { name: 'w>v', re: /w/g, to: 'v' },
];

export function shiftWord(w: string, picks: number[], l?: Pick<Lang, 'gem' | 'dbl'>): string {
  let s = w.toLowerCase();
  for (const i of picks) s = s.replace(SHIFTS[i].re, SHIFTS[i].to);
  s = tidy(s, l);
  return s || w.toLowerCase();
}

const LANG_LISTS = ['clusters', 'codas', 'finals', 'mEnd', 'fEnd', 'placeSuf', 'landSuf', 'dynSuf', 'deitySuf', 'ethnoSuf'] as const;

function mergeUnits(items: string[], weights: number[]): [string[], number[]] {
  const m = new Map<string, number>();
  items.forEach((it, i) => {
    if (!it) return;
    m.set(it, (m.get(it) ?? 0) + weights[i]);
  });
  return [Array.from(m.keys()), Array.from(m.values())];
}

/** Apply `n` regular sound shifts + a couple of fresh endings; returns the shift indices used. */
export function deriveLang(parent: Lang, rng: Rng, n = 2): { lang: Lang; picks: number[] } {
  const l: Lang = JSON.parse(JSON.stringify(parent));
  const all = [l.C, l.V, ...LANG_LISTS.map((k) => l[k])].flat().join(' ');
  const cand = SHIFTS.map((s, i) => i).filter((i) => {
    SHIFTS[i].re.lastIndex = 0;
    const hit = SHIFTS[i].re.test(all);
    SHIFTS[i].re.lastIndex = 0;
    return hit;
  });
  const picks: number[] = [];
  let tries = 0;
  while (picks.length < n && cand.length && tries++ < 20) {
    const c = rng.pick(cand);
    if (picks.includes(c)) continue;
    // avoid undoing each other (l>r with r>l etc.)
    const nm = SHIFTS[c].name;
    if (picks.some((p) => SHIFTS[p].name.split('>').reverse().join('>') === nm)) continue;
    picks.push(c);
  }
  const ap = (w: string) => shiftWord(w, picks, l);
  for (const i of picks) l.shifts.push(SHIFTS[i].name);
  [l.C, l.Cw] = mergeUnits(l.C.map(ap), l.Cw);
  [l.V, l.Vw] = mergeUnits(l.V.map(ap), l.Vw);
  l.C = l.C.filter(Boolean);
  for (const k of LANG_LISTS) l[k] = Array.from(new Set(l[k].map(ap).filter(Boolean)));
  l.ethnoStem = '';
  // changed endings: replace one or two
  const swap = (arr: string[], kind: 'm' | 'f' | 'place' | 'land') => {
    if (arr.length > 1 && rng.chance(0.7)) arr[rng.int(1, arr.length - 1)] = genMorph(l, rng, kind);
  };
  swap(l.mEnd, 'm');
  swap(l.fEnd, 'f');
  swap(l.placeSuf, 'place');
  if (rng.chance(0.4)) swap(l.landSuf, 'land');
  // small drift in orthography
  if (rng.chance(0.15)) l.clusterRate = Math.max(0, l.clusterRate + rng.range(-0.1, 0.1));
  return { lang: l, picks };
}

export function mixLang(a: Lang, b: Lang, rng: Rng): Lang {
  const l: Lang = JSON.parse(JSON.stringify(a));
  const mixW = (ia: string[], wa: number[], ib: string[], wb: number[], max: number): [string[], number[]] => {
    const m = new Map<string, number>();
    ia.forEach((x, i) => m.set(x, (m.get(x) ?? 0) + wa[i] * 0.5));
    ib.forEach((x, i) => m.set(x, (m.get(x) ?? 0) + wb[i] * 0.5));
    const e = Array.from(m.entries()).sort((p, q) => q[1] - p[1]).slice(0, max);
    return [e.map((x) => x[0]), e.map((x) => x[1])];
  };
  [l.C, l.Cw] = mixW(a.C, a.Cw, b.C, b.Cw, 16);
  [l.V, l.Vw] = mixW(a.V, a.Vw, b.V, b.Vw, 10);
  const mixList = (x: string[], y: string[], n: number): string[] => {
    const out: string[] = [];
    const ax = x.slice(0, Math.ceil(n / 2) + 1);
    const by = y.slice(0, Math.ceil(n / 2) + 1);
    for (let i = 0; i < Math.max(ax.length, by.length); i++) {
      if (ax[i] && !out.includes(ax[i])) out.push(ax[i]);
      if (by[i] && !out.includes(by[i])) out.push(by[i]);
    }
    return rng.chance(0.5) ? out.slice(0, n) : out.slice(0, n + 1);
  };
  for (const k of LANG_LISTS) l[k] = mixList(a[k], b[k], k === 'clusters' ? 10 : k === 'codas' || k === 'finals' ? 8 : 5);
  l.templates = Array.from(new Set(a.templates.concat(b.templates)));
  l.clusterRate = (a.clusterRate + b.clusterRate) / 2;
  l.harmony = false;
  l.apos = Math.max(a.apos, b.apos) * 0.7;
  l.dbl = Math.max(a.dbl, b.dbl) * 0.7;
  l.gem = a.gem || b.gem;
  l.hiatus = a.hiatus && b.hiatus;
  l.arch = a.arch;
  l.ethnoStem = '';
  l.shifts = ['hybrid'];
  return l;
}

// ---------------------------------------------------------------------------
// name generation
// ---------------------------------------------------------------------------

export const newPool = (): Pool => ({ m: [], f: [], p: [] });

function lenOk(s: string, lo: number, hi: number): boolean {
  return s.length >= lo && s.length <= hi;
}

export function genPerson(l: Lang, rng: Rng, sex: 'm' | 'f'): string {
  let best = '';
  for (let t = 0; t < 10; t++) {
    const stem = genStem(l, rng, rng.chance(0.62) ? 1 : 2);
    const end = hw(rng, sex === 'm' ? l.mEnd : l.fEnd);
    const w = join(stem, end, l);
    if (isV(w[0]) && rng.chance(0.3)) continue; // prefer consonant starts a bit
    best = w;
    if (lenOk(w, 4, 10) && /[aeiouy]/.test(w)) return cap(w);
  }
  return cap(best || genStem(l, rng, 2));
}

export function drawPerson(l: Lang, pool: Pool, rng: Rng, sex: 'm' | 'f'): string {
  const arr = sex === 'm' ? pool.m : pool.f;
  if (arr.length < POOL_SIZE && (arr.length < 6 || rng.chance(0.3))) {
    const n = genPerson(l, rng, sex);
    if (!arr.includes(n)) {
      arr.push(n);
      return n;
    }
  }
  if (arr.length && rng.chance(0.93)) return arr[Math.floor(arr.length * Math.pow(rng.next(), 1.7))];
  return genPerson(l, rng, sex);
}

export function drawStem(l: Lang, pool: Pool, rng: Rng): string {
  if (pool.p.length < 18 && (pool.p.length < 5 || rng.chance(0.35))) {
    const s = genStem(l, rng, rng.chance(0.55) ? 2 : 1);
    if (!pool.p.includes(s)) {
      pool.p.push(s);
      return s;
    }
  }
  if (pool.p.length) return pool.p[Math.floor(pool.p.length * Math.pow(rng.next(), 1.4))];
  return genStem(l, rng, 2);
}

function withSuffix(l: Lang, pool: Pool, rng: Rng, sufs: string[], hi: number): string {
  let best = '';
  for (let t = 0; t < 10; t++) {
    const stem = drawStem(l, pool, rng);
    const suf = hw(rng, sufs);
    if (stem.endsWith(suf.slice(0, 2)) || suf.startsWith(stem.slice(-2))) continue;
    const w = join(stem, suf, l);
    best = w;
    if (lenOk(w, 4, hi)) return cap(w);
  }
  return cap(best || join(drawStem(l, pool, rng), sufs[0] ?? "a", l));
}

export function genPlace(l: Lang, pool: Pool, rng: Rng): string {
  return withSuffix(l, pool, rng, l.placeSuf, 10);
}

export function genDynasty(l: Lang, pool: Pool, rng: Rng): string {
  if (rng.chance(0.25)) {
    // patronymic of a stock male name
    const base = pool.m.length ? pool.m[Math.floor(pool.m.length * rng.next())] : genStem(l, rng, 1);
    return cap(join(base.toLowerCase(), hw(rng, l.dynSuf), l));
  }
  return withSuffix(l, pool, rng, l.dynSuf, 11);
}

export function genDeity(l: Lang, pool: Pool, rng: Rng): string {
  for (let t = 0; t < 8; t++) {
    const w = rng.chance(0.7) ? join(genStem(l, rng, 1), hw(rng, l.deitySuf), l) : genStem(l, rng, 2);
    if (lenOk(w, 4, 9)) return cap(w);
  }
  return cap(genStem(l, rng, 2));
}

export function genRealm(l: Lang, pool: Pool, rng: Rng): string {
  for (let t = 0; t < 10; t++) {
    const stem = l.ethnoStem && rng.chance(0.45) ? l.ethnoStem : drawStem(l, pool, rng);
    const w = join(stem, hw(rng, l.landSuf), l);
    if (lenOk(w, 4, 10)) return cap(w);
  }
  return cap(join(drawStem(l, pool, rng), l.landSuf[0] ?? 'ia', l));
}

export function genWord(l: Lang, rng: Rng): string {
  for (let t = 0; t < 8; t++) {
    const w = genStem(l, rng, rng.chance(0.5) ? 2 : 3);
    if (lenOk(w, 5, 10)) return cap(w);
  }
  return cap(genStem(l, rng, 3));
}

/** The people's own name: stem + ethnonym suffix. Sets lang.ethnoStem. */
export function genEthnonym(l: Lang, rng: Rng): string {
  for (let t = 0; t < 12; t++) {
    const stem = genStem(l, rng, rng.chance(0.5) ? 1 : 2);
    const w = join(stem, hw(rng, l.ethnoSuf), l);
    if (lenOk(w, 5, 9)) {
      l.ethnoStem = stem;
      return cap(w);
    }
  }
  const stem = genStem(l, rng, 2);
  l.ethnoStem = stem;
  return cap(stem);
}

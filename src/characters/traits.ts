// Trait catalogue: ~60 traits with skill/personality/health effects, opposites and opinion effects.

import type { InfoEntry } from '../core/api';
import type { Personality, Skills } from '../core/types';

export type TraitGroup = 'personality' | 'congenital' | 'education' | 'acquired';

export interface TraitDef extends InfoEntry {
  group: TraitGroup;
  /** Additive skill deltas. */
  skills?: Partial<Skills>;
  /** Additive personality-axis deltas. */
  axes?: Partial<Personality>;
  /** Shifts the character's target health (0..10 scale). */
  health?: number;
  /** Additive fertility delta. */
  fertility?: number;
  /** Mortality hazard multiplier delta (+0.2 = 20% more deadly). */
  life?: number;
  /** Universal opinion everybody holds of a bearer. */
  adm?: number;
  /** Probability that each parent passes a congenital trait on. */
  heritable?: number;
  /** Chance a newborn spontaneously has this congenital trait. */
  spawn?: number;
  /** Selection weight among personality traits. */
  weight?: number;
  /** Temporary condition (cleared automatically). */
  temp?: boolean;
  opposites: string[];
}

export const TRAITS: Record<string, TraitDef> = {};

type Extra = Partial<Omit<TraitDef, 'id' | 'name' | 'desc' | 'icon' | 'tone' | 'group' | 'opposites'>>;

function def(id: string, group: TraitGroup, name: string, icon: string, tone: 'good' | 'bad' | 'neutral', desc: string, x: Extra = {}): void {
  TRAITS[id] = { id, name, desc, icon, tone, group, opposites: [], ...x };
}

// ---- personality ---------------------------------------------------------
const P = 'personality';
def('brave', P, 'Brave', '🦁', 'good', 'Faces danger without flinching.', { axes: { boldness: 0.6 }, skills: { prowess: 1, martial: 1 }, adm: 5 });
def('craven', P, 'Craven', '🐔', 'bad', 'Shrinks from danger and conflict.', { axes: { boldness: -0.6 }, skills: { prowess: -1, martial: -1 }, adm: -6 });
def('ambitious', P, 'Ambitious', '🎯', 'neutral', 'Hungers for power and station.', { axes: { ambition: 0.6 }, skills: { intrigue: 1 } });
def('content', P, 'Content', '🍃', 'neutral', 'Satisfied with what they have.', { axes: { ambition: -0.5 }, life: -0.03 });
def('greedy', P, 'Greedy', '💰', 'bad', 'Never has enough coin.', { axes: { greed: 0.6 }, skills: { stewardship: 1 }, adm: -6 });
def('generous', P, 'Generous', '🎁', 'good', 'Gives freely to others.', { axes: { greed: -0.6 }, skills: { diplomacy: 1 }, adm: 8 });
def('honest', P, 'Honest', '🕊️', 'good', 'Speaks plainly and keeps their word.', { axes: { honor: 0.6 }, skills: { intrigue: -1 }, adm: 6 });
def('deceitful', P, 'Deceitful', '🦊', 'bad', 'Lies as easily as breathing.', { axes: { honor: -0.6 }, skills: { intrigue: 2 }, adm: -6 });
def('compassionate', P, 'Compassionate', '💗', 'good', 'Feels the suffering of others.', { axes: { compassion: 0.6 }, adm: 8 });
def('callous', P, 'Callous', '🪨', 'bad', 'Indifferent to the pain of others.', { axes: { compassion: -0.5 }, skills: { intrigue: 1 }, adm: -6 });
def('sadistic', P, 'Sadistic', '🩸', 'bad', 'Takes pleasure in cruelty.', { axes: { compassion: -0.9, vengefulness: 0.2 }, skills: { intrigue: 1 }, adm: -15, weight: 0.25 });
def('zealous', P, 'Zealous', '🔥', 'neutral', 'Burns with devotion to the faith.', { axes: { zeal: 0.7 }, skills: { learning: 1 } });
def('cynical', P, 'Cynical', '🙄', 'neutral', 'Doubts the gods and every sermon.', { axes: { zeal: -0.6 }, skills: { learning: 1 } });
def('calm', P, 'Calm', '🌊', 'good', 'Keeps a level head.', { axes: { rationality: 0.5 }, adm: 3 });
def('wrathful', P, 'Wrathful', '💢', 'bad', 'Quick to rage and slow to cool.', { axes: { rationality: -0.6 }, skills: { martial: 1, prowess: 1 }, adm: -5 });
def('gregarious', P, 'Gregarious', '🗣️', 'good', 'Loves company and conversation.', { axes: { sociability: 0.6 }, skills: { diplomacy: 2 }, adm: 5 });
def('shy', P, 'Shy', '🫣', 'neutral', 'Prefers solitude to crowds.', { axes: { sociability: -0.6 }, skills: { diplomacy: -1, learning: 1 } });
def('forgiving', P, 'Forgiving', '🤝', 'good', 'Lets old wrongs lie.', { axes: { vengefulness: -0.6 }, adm: 3 });
def('vengeful', P, 'Vengeful', '🗡️', 'bad', 'Never forgets a slight.', { axes: { vengefulness: 0.6 }, adm: -3 });
def('just', P, 'Just', '⚖️', 'good', 'Weighs every case fairly.', { axes: { honor: 0.3, rationality: 0.2, compassion: 0.1 }, adm: 8 });
def('arbitrary', P, 'Arbitrary', '🎲', 'bad', 'Rules by whim.', { axes: { honor: -0.3, rationality: -0.2 }, adm: -8 });
def('diligent', P, 'Diligent', '🛠️', 'good', 'Works hard and finishes what is begun.', { axes: { ambition: 0.2, rationality: 0.2 }, skills: { stewardship: 2 } });
def('lazy', P, 'Lazy', '🛌', 'bad', 'Avoids effort wherever possible.', { axes: { ambition: -0.3 }, skills: { stewardship: -2 }, adm: -4 });
def('chaste', P, 'Chaste', '🕯️', 'neutral', 'Keeps to restraint and vows.', { axes: { zeal: 0.2, rationality: 0.1 }, fertility: -0.1 });
def('lustful', P, 'Lustful', '💋', 'neutral', 'Ruled by desire.', { axes: { rationality: -0.2 }, fertility: 0.15, adm: -2 });
def('humble', P, 'Humble', '🙇', 'good', 'Wears power lightly.', { axes: { ambition: -0.2, greed: -0.2 }, adm: 3 });
def('arrogant', P, 'Arrogant', '👑', 'bad', 'Believes themselves above others.', { axes: { ambition: 0.3 }, skills: { diplomacy: -1 }, adm: -6 });
def('patient', P, 'Patient', '⏳', 'good', 'Can wait years for the right moment.', { axes: { rationality: 0.6 }, skills: { intrigue: 1 } });
def('impatient', P, 'Impatient', '⚡', 'bad', 'Demands results now.', { axes: { rationality: -0.4 }, adm: -2 });
def('trusting', P, 'Trusting', '🫶', 'neutral', 'Assumes the best of people.', { axes: { honor: 0.1, vengefulness: -0.2 }, skills: { intrigue: -2 }, adm: 2 });
def('paranoid', P, 'Paranoid', '👁️', 'bad', 'Sees conspiracies everywhere.', { axes: { vengefulness: 0.3, boldness: -0.1, sociability: -0.2 }, skills: { intrigue: 2 }, adm: -4 });
def('temperate', P, 'Temperate', '🍵', 'good', 'Moderate in all appetites.', { axes: { rationality: 0.2 }, health: 0.4, adm: 2 });
def('gluttonous', P, 'Gluttonous', '🍗', 'bad', 'Cannot resist a full table.', { axes: { greed: 0.2 }, health: -0.6, life: 0.1, adm: -3 });

// ---- congenital ----------------------------------------------------------
const C = 'congenital';
def('genius', C, 'Genius', '🌟', 'good', 'A mind of rare brilliance.', {
  skills: { diplomacy: 3, martial: 3, stewardship: 3, intrigue: 3, learning: 4 }, adm: 8, heritable: 0.25, spawn: 0.012,
});
def('quick', C, 'Quick', '💡', 'good', 'Learns fast and thinks faster.', {
  skills: { diplomacy: 2, martial: 2, stewardship: 2, intrigue: 2, learning: 2 }, adm: 3, heritable: 0.35, spawn: 0.05,
});
def('slow', C, 'Slow', '🐌', 'bad', 'Dull of wit.', {
  skills: { diplomacy: -2, martial: -2, stewardship: -2, intrigue: -2, learning: -2 }, adm: -3, heritable: 0.3, spawn: 0.04,
});
def('strong', C, 'Strong', '💪', 'good', 'Broad of shoulder and tireless.', { skills: { prowess: 4 }, health: 0.5, adm: 3, heritable: 0.4, spawn: 0.06 });
def('weak', C, 'Weak', '🥀', 'bad', 'Slight and easily winded.', { skills: { prowess: -3 }, health: -0.5, adm: -2, heritable: 0.3, spawn: 0.04 });
def('comely', C, 'Comely', '✨', 'good', 'Pleasing to look upon.', { skills: { diplomacy: 2 }, fertility: 0.1, adm: 4, heritable: 0.4, spawn: 0.07 });
def('homely', C, 'Homely', '😐', 'bad', 'Plain of face.', { skills: { diplomacy: -2 }, adm: -2, heritable: 0.4, spawn: 0.06 });
def('giant', C, 'Giant', '🗻', 'good', 'Towers over other men.', { skills: { prowess: 3, martial: 1 }, health: 0.2, adm: 2, heritable: 0.5, spawn: 0.01 });
def('dwarf', C, 'Dwarf', '🍄', 'neutral', 'Short of stature.', { skills: { prowess: -2, intrigue: 1 }, health: -0.2, heritable: 0.5, spawn: 0.01 });
def('fecund', C, 'Fecund', '🌱', 'good', 'Remarkably fertile.', { fertility: 0.3, heritable: 0.45, spawn: 0.05 });
def('barren', C, 'Barren', '🏜️', 'bad', 'Unlikely to bear children.', { fertility: -0.5, heritable: 0.1, spawn: 0.025 });
def('robust', C, 'Robust', '🛡️', 'good', 'Hale and hardy.', { health: 1.2, life: -0.15, heritable: 0.4, spawn: 0.06 });
def('frail', C, 'Frail', '🕸️', 'bad', 'Sickly from birth.', { health: -1.5, life: 0.25, heritable: 0.35, spawn: 0.05 });

// ---- education -----------------------------------------------------------
const E = 'education';
def('strategist', E, 'Strategist', '♟️', 'good', 'Schooled in war and the field.', { skills: { martial: 4 }, adm: 2 });
def('administrator', E, 'Administrator', '📜', 'good', 'Schooled in accounts and estates.', { skills: { stewardship: 4 }, adm: 2 });
def('diplomat', E, 'Diplomat', '🕴️', 'good', 'Schooled in courts and courtesy.', { skills: { diplomacy: 4 }, adm: 2 });
def('schemer', E, 'Schemer', '🎭', 'neutral', 'Schooled in secrets and knives.', { skills: { intrigue: 4 } });
def('scholar', E, 'Scholar', '📚', 'good', 'Schooled in letters and lore.', { skills: { learning: 4 }, adm: 2 });
def('mystic', E, 'Mystic', '🔮', 'neutral', 'Schooled in rites and visions.', { skills: { learning: 2, intrigue: 1 }, axes: { zeal: 0.2 } });
def('duelist', E, 'Duelist', '🤺', 'good', 'Schooled in blade and bearing.', { skills: { prowess: 4 }, adm: 2 });

// ---- acquired ------------------------------------------------------------
const A = 'acquired';
def('wounded', A, 'Wounded', '🩹', 'bad', 'Nursing a recent wound.', { health: -2, skills: { prowess: -2 }, life: 0.5, temp: true });
def('ill', A, 'Ill', '🤒', 'bad', 'Laid low by sickness.', { health: -3, life: 1.2, temp: true });
def('maimed', A, 'Maimed', '🦿', 'bad', 'Permanently crippled by injury.', { skills: { prowess: -4, martial: -1 }, health: -0.8, adm: -2 });
def('scarred', A, 'Scarred', '⚔️', 'neutral', 'Bears the marks of old fights.', { skills: { diplomacy: -1, prowess: 1 } });
def('mad', A, 'Mad', '🌀', 'bad', 'Reason has deserted them.', { axes: { rationality: -0.8 }, skills: { stewardship: -3, diplomacy: -3, intrigue: 2 }, adm: -10 });
def('drunkard', A, 'Drunkard', '🍺', 'bad', 'Drowns their days in drink.', { skills: { stewardship: -2, prowess: -1 }, health: -0.8, life: 0.15, adm: -5 });
def('kinslayer', A, 'Kinslayer', '☠️', 'bad', 'Has spilled the blood of kin.', { axes: { compassion: -0.2 }, adm: -35 });
def('pilgrim', A, 'Pilgrim', '🥾', 'good', 'Has walked the holy roads.', { axes: { zeal: 0.1 }, adm: 6 });
def('saintly', A, 'Saintly', '😇', 'good', 'Revered as a living saint.', { axes: { zeal: 0.3, compassion: 0.2 }, adm: 25 });
def('excommunicate', A, 'Excommunicate', '🚫', 'bad', 'Cast out by the faith.', { adm: -20 });
def('blessed', A, 'Blessed', '🌞', 'good', 'Touched by divine favour.', {
  skills: { diplomacy: 2, martial: 2, stewardship: 2, intrigue: 2, learning: 2 }, health: 1.5, life: -0.2, adm: 10,
});
def('cursed', A, 'Cursed', '🌑', 'bad', 'Marked by a divine curse.', {
  skills: { diplomacy: -2, martial: -2, stewardship: -2, intrigue: -2, learning: -2 }, health: -1.5, fertility: -0.25, life: 0.3, adm: -10,
});
def('conqueror', A, 'Conqueror', '🏴', 'good', 'Won wide lands by the sword.', { skills: { martial: 2 }, axes: { ambition: 0.1 }, adm: 8 });
def('peacemaker', A, 'Peacemaker', '🕊', 'good', 'Ended wars through negotiation.', { skills: { diplomacy: 2 }, adm: 8 });
def('poet', A, 'Poet', '🪶', 'good', 'Author of a celebrated epic.', { skills: { learning: 2, diplomacy: 1 }, adm: 4 });
def('hunter', A, 'Hunter', '🏹', 'good', 'Master of the chase.', { skills: { prowess: 2 }, health: 0.2, adm: 2 });
def('veteran', A, 'Veteran', '🎖️', 'good', 'Hardened by many battles.', { skills: { martial: 2, prowess: 1 }, adm: 3 });

// ---- opposites -----------------------------------------------------------
const PAIRS: string[][] = [
  ['brave', 'craven'], ['ambitious', 'content'], ['greedy', 'generous'], ['honest', 'deceitful'],
  ['compassionate', 'callous', 'sadistic'], ['zealous', 'cynical'], ['calm', 'wrathful'], ['gregarious', 'shy'],
  ['forgiving', 'vengeful'], ['just', 'arbitrary'], ['diligent', 'lazy'], ['chaste', 'lustful'],
  ['humble', 'arrogant'], ['patient', 'impatient'], ['trusting', 'paranoid'], ['temperate', 'gluttonous'],
];
export const PERSONALITY_GROUPS: string[][] = PAIRS;
const OTHER_OPPOSITES: string[][] = [
  ['genius', 'slow'], ['quick', 'slow'], ['strong', 'weak'], ['comely', 'homely'], ['giant', 'dwarf'],
  ['fecund', 'barren'], ['robust', 'frail'], ['blessed', 'cursed'], ['saintly', 'excommunicate'],
  ['saintly', 'kinslayer'], ['peacemaker', 'kinslayer'], ['wounded', 'maimed'], ['sane', 'mad'],
  ['calm', 'mad'], ['just', 'mad'],
];
function link(a: string, b: string): void {
  const da = TRAITS[a];
  const db = TRAITS[b];
  if (!da || !db || a === b) return;
  if (!da.opposites.includes(b)) da.opposites.push(b);
  if (!db.opposites.includes(a)) db.opposites.push(a);
}
for (const grp of [...PAIRS, ...OTHER_OPPOSITES]) {
  for (let i = 0; i < grp.length; i++) for (let j = i + 1; j < grp.length; j++) link(grp[i], grp[j]);
}
// 'ill' and 'robust' simply cannot coexist for long; keep them compatible but 'wounded'/'maimed' exclusive.

export const CONGENITAL_IDS = Object.values(TRAITS).filter((t) => t.group === 'congenital').map((t) => t.id);
export const EDUCATION_IDS = Object.values(TRAITS).filter((t) => t.group === 'education').map((t) => t.id);

export function traitDef(id: string): TraitDef | undefined {
  return TRAITS[id];
}

export function traitInfoOf(id: string): InfoEntry {
  const t = TRAITS[id];
  if (t) return { id: t.id, name: t.name, desc: t.desc, icon: t.icon, tone: t.tone };
  const name = id ? id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ') : 'Unknown';
  return { id, name, desc: 'An unrecorded quirk of character.', icon: '❔', tone: 'neutral' };
}

/** Education trait that best matches a set of skills. */
export function educationFor(skills: Skills): string {
  const pairs: [string, number][] = [
    ['diplomat', skills.diplomacy], ['strategist', skills.martial], ['administrator', skills.stewardship],
    ['schemer', skills.intrigue], ['scholar', skills.learning], ['duelist', skills.prowess * 0.8],
    ['mystic', skills.learning * 0.6 + skills.intrigue * 0.3],
  ];
  pairs.sort((a, b) => b[1] - a[1]);
  return pairs[0][0];
}

/** Epithet candidates by trait (used when a ruler deserves one). */
export const ZERO_PERSONALITY: Personality = {
  boldness: 0, ambition: 0, greed: 0, honor: 0, compassion: 0, zeal: 0, rationality: 0, sociability: 0, vengefulness: 0,
};

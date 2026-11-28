// Text tables: mottos, fallback names, numerals, bio phrasing.

import type { Rng } from '../core/rng';
import type { Sex } from '../core/types';

const VIRTUES = [
  'Honor', 'Valor', 'Faith', 'Strength', 'Glory', 'Duty', 'Iron', 'Blood', 'Loyalty', 'Wisdom', 'Justice',
  'Patience', 'Vigilance', 'Resolve', 'Pride', 'Mercy', 'Harvest', 'Fire', 'Oath', 'Fortune', 'Thunder', 'Memory',
];
const NEVER = ['yield', 'forget', 'kneel', 'waver', 'falter', 'sleep', 'retreat'];
const VERBS: [string, string][] = [
  ['rise', 'fall'], ['endure', 'perish'], ['conquer', 'bow'], ['remember', 'forget'], ['stand', 'break'],
];

export function makeMotto(rng: Rng): string {
  const v = () => rng.pick(VIRTUES);
  switch (rng.int(0, 6)) {
    case 0:
      return `${v()} above all`;
    case 1: {
      const a = v();
      let b = v();
      if (b === a) b = 'Honor';
      return `${a} and ${b}`;
    }
    case 2:
      return `In ${v()} we endure`;
    case 3:
      return `Never ${rng.pick(NEVER)}`;
    case 4:
      return `${v()} before ${v()}`;
    case 5: {
      const [a, b] = rng.pick(VERBS);
      return `We ${a}, we do not ${b}`;
    }
    default:
      return `By ${v()} alone`;
  }
}

const SYL_A = ['Al', 'Ber', 'Cor', 'Dar', 'El', 'Fen', 'Gar', 'Hal', 'Is', 'Jor', 'Kar', 'Lor', 'Mar', 'Nor', 'Os', 'Per', 'Ro', 'Sev', 'Tor', 'Ul', 'Var', 'Wen', 'Yor', 'Zan'];
const SYL_B = ['a', 'e', 'i', 'o', 'u', 'an', 'en', 'in', 'or', 'ar'];
const SYL_C_M = ['d', 'k', 'n', 'r', 'th', 'gar', 'mund', 'ric', 'vin', 'bold'];
const SYL_C_F = ['a', 'ia', 'ra', 'la', 'wen', 'lind', 'eth', 'ys', 'ine', 'elle'];

/** Used only when the culture module cannot name a person. */
export function fallbackName(rng: Rng, sex: Sex): string {
  const tail = sex === 'm' ? SYL_C_M : SYL_C_F;
  return rng.pick(SYL_A) + rng.pick(SYL_B) + rng.pick(tail);
}
export function fallbackDynastyName(rng: Rng): string {
  return rng.pick(SYL_A) + rng.pick(SYL_B) + rng.pick(['s', 'n', 'th', 'ar', 'on', 'ez']);
}

const ROMAN: [number, string][] = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];
export function roman(n: number): string {
  let out = '';
  for (const [v, s] of ROMAN) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

export const DEATH_TEXT: Record<string, string> = {
  old_age: 'dies of old age',
  illness: 'succumbs to illness',
  plague: 'is carried off by plague',
  battle: 'falls in battle',
  murder: 'is murdered',
  execution: 'is executed',
  childbirth: 'dies in childbirth',
  accident: 'dies in an accident',
  duel: 'is slain in a duel',
  divine: 'is struck down by divine wrath',
  disaster: 'perishes in a disaster',
  starvation: 'starves',
  unknown: 'vanishes from the records',
};

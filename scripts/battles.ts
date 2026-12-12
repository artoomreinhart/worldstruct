// npm run sim:battles [-- 16]
// A fixed mix of campaign encounters. Every sample is one active, non-routing
// regiment in one tactical step. A crowded regiment counts once per category.
import { BATTLE_STEPS_PER_DAY } from '../src/core/constants';
import type { Battle } from '../src/core/types';
import { simulate } from '../src/military/tactical/preview';
import { rectGap } from '../src/military/tactical/resolve';
import { T } from '../src/military/tactical/stats';
import { isFlier } from '../src/military/tactical/steer';

const scenarios: [string, string, number?][] = [
  ['small', 'flat'], ['even', 'flat'], ['even', 'lake'], ['big', 'flat'],
  ['steppe', 'hill'], ['even', 'forest'], ['even', 'coast'], ['assault', 'flat'],
  ['horde', 'flat'], ['even', 'flat', 2], ['big', 'flat', 4],
];
const n = Number(process.argv[2] ?? 16);
if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Supply a positive integer seed count.');

function tally() {
  return { battles: 0, steps: 0, samples: 0, allies: 0, enemies: 0, sameLayer: 0, invalid: 0, atLimit: 0, unfinished: 0 };
}
type Tally = ReturnType<typeof tally>;

function sample(b: Battle, counts: Tally): void {
  if (b.phase === 'deploy' || b.phase === 'over') return;
  const active = b.regiments.filter(r => r.men > 0 && r.state !== 'gone' && r.state !== 'routing');
  for (const a of active) {
    counts.samples++;
    if (!Number.isFinite(a.x + a.y + a.facing) || Math.hypot(a.x - b.x, a.y - b.y) > b.radius + 1e-6) counts.invalid++;
    let ally = false, enemy = false, sameLayer = false;
    for (const c of active) {
      if (c === a || (c.x - a.x) ** 2 + (c.y - a.y) ** 2 > 9) continue;
      if (rectGap(a, c) >= -0.105) continue;
      if (isFlier(a) === isFlier(c)) sameLayer = true;
      if (a.side === c.side) ally = true;
      else enemy = true;
    }
    if (sameLayer) counts.sameLayer++;
    if (ally) counts.allies++;
    if (enemy) counts.enemies++;
  }
}

function report(scenario: string, t: Tally) {
  const percent = (count: number) => (100 * count / Math.max(1, t.samples)).toFixed(2) + '%';
  return {
    scenario, battles: t.battles, 'mean days': (t.steps / t.battles / BATTLE_STEPS_PER_DAY).toFixed(2),
    samples: t.samples, 'overlap allies': percent(t.allies), 'overlap enemies': percent(t.enemies),
    'any same layer': percent(t.sameLayer), invalid: t.invalid, 'long battles': t.atLimit, unfinished: t.unfinished,
  };
}

const total = tally();
const rows = scenarios.map(([preset, terrain, age]) => {
  const t = tally();
  for (let seed = 1; seed <= n; seed++) {
    const end = simulate({ seed, preset, terrain, attAge: age, defAge: age, observer: b => sample(b, t) });
    t.battles++;
    t.steps += end.step;
    // Some battles reach this length while an already decided retreat plays out.
    if (end.step >= (end.kind === 'assault' ? T.MAX_ASSAULT_STEPS : T.MAX_STEPS)) t.atLimit++;
    if (end.endTick === null) t.unfinished++;
  }
  for (const key of Object.keys(t) as (keyof Tally)[]) total[key] += t[key];
  return report([preset, terrain, age && 'age ' + age].filter(Boolean).join(' / '), t);
});
console.table([...rows, report('All', total)]);
if (total.invalid || total.unfinished) process.exitCode = 1;

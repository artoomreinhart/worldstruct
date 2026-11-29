// Balance statistics over many seeds:
//   npx tsx src/military/tactical/tune.ts [preset] [terrain] [n] [attMul] [attQuality] [attAge] [defAge]
//   npx tsx src/military/tactical/tune.ts ages [terrain] [n]   same-age and age-gap tables
import { matchup, type MatchStats, type SimOpts } from './preview';

const preset = process.argv[2] ?? 'even';
const terrain = process.argv[3] ?? 'flat';
const n = Number(process.argv[4] ?? 30);
const num = (i: number): number | undefined => (process.argv[i] ? Number(process.argv[i]) : undefined);

const pct = (x: number): string => `${(x * 100).toFixed(0)}%`;

function line(label: string, m: MatchStats): string {
  return `${label}: attacker wins ${m.wins}/${m.n} | days avg ${m.days.toFixed(1)} [${m.daysRange[0].toFixed(1)}..${m.daysRange[1].toFixed(1)}] | winner loss ${pct(m.winnerLoss)} [${pct(m.winnerRange[0])}..${pct(m.winnerRange[1])}] | loser loss ${pct(m.loserLoss)} [${pct(m.loserRange[0])}..${pct(m.loserRange[1])}] | timeouts ${m.timeouts}`;
}

if (preset === 'ages') {
  const run = (o: Omit<SimOpts, 'seed' | 'terrain'>): MatchStats => matchup({ ...o, terrain }, n);
  console.log(`same age, even numbers (${terrain})`);
  for (let a = 0; a <= 5; a++) console.log(line(`  age ${a} vs ${a}`, run({ preset: 'even', attAge: a, defAge: a })));
  console.log('age gaps: the newer side as attacker, then as defender; loss figures are newer / older side');
  for (const [hi, lo] of [[1, 0], [2, 1], [3, 2], [4, 3], [5, 4], [2, 0], [3, 0], [4, 1], [5, 2], [5, 0]]) {
    for (const mul of [1, 1.5, 2, 3]) {
      if (mul > 1 && hi - lo !== 1) continue;
      // the older army is `mul` times as large as the newer one
      const asAtt = run({ preset: 'even', attAge: hi, defAge: lo, defMul: mul });
      const asDef = run({ preset: 'even', attAge: lo, defAge: hi, attMul: mul });
      const wins = asAtt.wins + (asDef.n - asDef.wins);
      console.log(
        `  ${hi} vs ${lo}, older x${mul}: newer wins ${wins}/${2 * n} | days ${((asAtt.days + asDef.days) / 2).toFixed(1)} | newer loss ${pct((asAtt.sideLoss[0] + asDef.sideLoss[1]) / 2)} older loss ${pct((asAtt.sideLoss[1] + asDef.sideLoss[0]) / 2)}`,
      );
    }
  }
} else {
  const attMul = num(5) ?? 1;
  const m = matchup({ preset, terrain, attMul, attQuality: num(6), attAge: num(7), defAge: num(8) }, n);
  console.log(line(`${preset}/${terrain} x${attMul}${num(7) !== undefined ? ` age ${num(7)} vs ${num(8) ?? num(7)}` : ''}`, m));
}

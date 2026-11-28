// Balance statistics over many seeds:  npx tsx src/military/tactical/tune.ts [preset] [terrain] [n] [attMul] [attQuality]
import { simulate } from './preview';

const preset = process.argv[2] ?? 'even';
const terrain = process.argv[3] ?? 'flat';
const n = Number(process.argv[4] ?? 30);
const attMul = Number(process.argv[5] ?? 1);
const attQuality = process.argv[6] ? Number(process.argv[6]) : undefined;
let w0 = 0;
let days = 0;
const winLoss: number[] = [];
const loseLoss: number[] = [];
const dur: number[] = [];
for (let s = 1; s <= n; s++) {
  const b = simulate({ seed: s, preset, terrain, attMul, attQuality });
  if (b.winner === 0) w0++;
  const w = b.winner ?? 0;
  const l = 1 - w;
  winLoss.push(b.sides[w].losses / Math.max(1, b.sides[w].startMen));
  loseLoss.push(b.sides[l].losses / Math.max(1, b.sides[l].startMen));
  dur.push(b.step / 6);
  days += b.step / 6;
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
console.log(
  `${preset}/${terrain} x${attMul}: attacker wins ${w0}/${n} | days avg ${avg(dur).toFixed(1)} [${q(dur, 0.1).toFixed(1)}..${q(dur, 0.9).toFixed(1)}] | winner loss ${(avg(winLoss) * 100).toFixed(0)}% [${(q(winLoss, 0.1) * 100).toFixed(0)}..${(q(winLoss, 0.9) * 100).toFixed(0)}] | loser loss ${(avg(loseLoss) * 100).toFixed(0)}% [${(q(loseLoss, 0.1) * 100).toFixed(0)}..${(q(loseLoss, 0.9) * 100).toFixed(0)}]`,
);

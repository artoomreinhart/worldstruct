// Headless simulation run for smoke-testing and balance checks:
//   npm run sim -- --years 200 --seed 42 --size small [--save-roundtrip]
// Prints a per-period summary and exits non-zero if any system threw.

import { DAYS_PER_YEAR } from '../src/core/constants';
import { loadGame, newGame, WORLD_SIZES } from '../src/core/game';
import { deserializeWorld, serializeWorld } from '../src/core/save';
import { activeWars, isAlive, isRealmAlive } from '../src/core/util';
import { SIM_MODULES } from '../src/modules';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const years = Number(arg('years', '100'));
const seed = Number(arg('seed', '12345'));
const size = arg('size', 'small') as keyof typeof WORLD_SIZES;
const every = Number(arg('every', '25'));
const roundtrip = process.argv.includes('--save-roundtrip');
const quiet = process.argv.includes('--quiet');

if (quiet) console.warn = () => {};

const dims = WORLD_SIZES[size];
const t0 = performance.now();
let game = newGame({ seed, width: dims.width, height: dims.height, tribes: dims.tribes, name: 'Headless' }, SIM_MODULES);
console.log(`worldgen + seeding: ${(performance.now() - t0).toFixed(0)} ms`);

function summary(): string {
  const w = game.world;
  let pop = 0;
  for (const s of w.settlements.values()) pop += s.pop;
  let realms = 0;
  let independent = 0;
  for (const r of w.realms.values()) {
    if (!isRealmAlive(r)) continue;
    realms++;
    if (r.liegeId === null && !r.landless) independent++;
  }
  let alive = 0;
  for (const c of w.characters.values()) if (isAlive(c)) alive++;
  let cultures = 0;
  for (const c of w.cultures.values()) if (c.extinctTick === null) cultures++;
  let religions = 0;
  for (const r of w.religions.values()) if (r.extinctTick === null) religions++;
  return (
    `Y${String(Math.floor(w.tick / DAYS_PER_YEAR) + 1).padStart(4)} | pop ${String(Math.round(pop)).padStart(7)} | ` +
    `settlements ${String(w.settlements.size).padStart(4)} | realms ${String(realms).padStart(3)} (${independent} indep) | ` +
    `chars ${String(alive).padStart(5)}/${w.characters.size} | cultures ${cultures} | faiths ${religions} | ` +
    `wars ${activeWars(w).length}/${w.wars.size} | armies ${w.armies.size} | units ${w.units.size} | ` +
    `chronicle ${w.chronicle.length} | errors ${game.errorCount}`
  );
}

console.log(summary());
const t1 = performance.now();
for (let y = 1; y <= years; y++) {
  for (let d = 0; d < DAYS_PER_YEAR; d++) game.step();
  if (y % every === 0 || y === years) console.log(summary());
  if (roundtrip && y === Math.floor(years / 2)) {
    const json = serializeWorld(game.world);
    game = loadGame(deserializeWorld(json), SIM_MODULES);
    console.log(`-- save roundtrip ok (${(json.length / 1024).toFixed(0)} KiB) --`);
  }
}
const ms = performance.now() - t1;
console.log(`simulated ${years} years in ${(ms / 1000).toFixed(1)} s (${((years * DAYS_PER_YEAR) / (ms / 1000)).toFixed(0)} ticks/s)`);

const notable = game.world.chronicle.filter((e) => e.importance >= 2).slice(-25);
if (notable.length) {
  console.log('\nRecent notable history:');
  for (const e of notable) console.log(`  Y${Math.floor(e.tick / DAYS_PER_YEAR) + 1} [${e.category}] ${e.text}`);
}

if (game.errorCount > 0) {
  console.error(`\n${game.errorCount} system errors. First ones:`);
  for (const e of game.lastErrors.slice(0, 5)) console.error(e);
  process.exit(1);
}

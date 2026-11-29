// Headless simulation run for smoke-testing and balance checks:
//   npm run sim -- --years 200 --seed 42 --size small [--era 6] [--map earth] [--save-roundtrip]
// --era N starts every people in era N (index into ERA_NAMES, 0 = Stone Age .. 10 = Stellar Age).
// Prints a per-period summary and exits non-zero if any system threw.

import { readFileSync } from 'node:fs';
import { DAYS_PER_YEAR, ERA_NAMES, MAX_ERA } from '../src/core/constants';
import { BUILTIN_MAPS, builtinMap } from '../src/core/maps';
import { parseTerrainMap } from '../src/core/terrain';
import { loadGame, newGame, suggestTribes, WORLD_SIZES } from '../src/core/game';
import { deserializeWorld, serializeWorld } from '../src/core/save';
import { activeWars, isAlive, isRealmAlive, realmPop, realmSettlements } from '../src/core/util';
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
const startEra = Number(arg('era', '0'));
if (!Number.isInteger(startEra) || startEra < 0 || startEra > MAX_ERA) {
  console.error(`--era must be a whole number from 0 to ${MAX_ERA}`);
  process.exit(2);
}

if (quiet) console.warn = () => {};

const preset = WORLD_SIZES[size];
const width = Number(arg('width', String(preset.width)));
const height = Number(arg('height', String(preset.height)));
const dims = { width, height, tribes: Number(arg('tribes', String(width === preset.width && height === preset.height ? preset.tribes : suggestTribes(width, height)))) };
const t0 = performance.now();
// --map earth | earth-small plays on a built-in map instead of a generated one
const mapId = arg('map', '');
const map = mapId ? builtinMap(mapId) : undefined;
if (mapId && !map) {
  console.error(`--map must be one of: ${BUILTIN_MAPS.map((m) => m.id).join(', ')}`);
  process.exit(2);
}
const terrain = map ? await parseTerrainMap(new Uint8Array(readFileSync(new URL(`../public/${map.file}`, import.meta.url)))) : undefined;
if (map && !process.argv.includes('--tribes')) dims.tribes = map.tribes;
let game = newGame({ seed, width: dims.width, height: dims.height, tribes: dims.tribes, name: map?.name ?? 'Headless', startEra, worldgen: terrain ? { terrain } : undefined }, SIM_MODULES);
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
  let topEra = 0;
  let lowEra = MAX_ERA;
  for (const c of w.cultures.values()) {
    if (c.extinctTick !== null) continue;
    cultures++;
    topEra = Math.max(topEra, c.era);
    lowEra = Math.min(lowEra, c.era);
  }
  let religions = 0;
  for (const r of w.religions.values()) if (r.extinctTick === null) religions++;
  return (
    `Y${String(Math.floor(w.tick / DAYS_PER_YEAR) + 1).padStart(4)} | pop ${String(Math.round(pop)).padStart(7)} | ` +
    `settlements ${String(w.settlements.size).padStart(4)} | realms ${String(realms).padStart(3)} (${independent} indep) | ` +
    `chars ${String(alive).padStart(5)}/${w.characters.size} | cultures ${cultures} | eras ${lowEra}-${topEra} (${ERA_NAMES[topEra]}) | faiths ${religions} | ` +
    `wars ${activeWars(w).length}/${w.wars.size} | armies ${w.armies.size} | units ${w.units.size} | ` +
    `chronicle ${w.chronicle.length} | errors ${game.errorCount}`
  );
}

console.log(summary());
/** Year in which some people first stood in each era (kept here: the chronicle forgets old entries). */
const eraFirsts: number[] = [];
const t1 = performance.now();
for (let y = 1; y <= years; y++) {
  for (let d = 0; d < DAYS_PER_YEAR; d++) game.step();
  for (const c of game.world.cultures.values()) {
    for (let e = startEra + 1; e <= c.era; e++) eraFirsts[e] ??= y;
  }
  if (y % every === 0 || y === years) console.log(summary());
  if (roundtrip && y === Math.floor(years / 2)) {
    const json = serializeWorld(game.world);
    game = loadGame(deserializeWorld(json), SIM_MODULES);
    console.log(`-- save roundtrip ok (${(json.length / 1024).toFixed(0)} KiB) --`);
  }
}
const ms = performance.now() - t1;
console.log(`simulated ${years} years in ${(ms / 1000).toFixed(1)} s (${((years * DAYS_PER_YEAR) / (ms / 1000)).toFixed(0)} ticks/s)`);

const w = game.world;
const yr = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
if (process.argv.includes('--report')) {
  const byCat: Record<string, number[]> = {};
  for (const e of w.chronicle) (byCat[e.category] ??= [0, 0, 0, 0])[e.importance]++;
  console.log('\nChronicle entries by category [imp1 / imp2 / imp3]:');
  for (const k in byCat) console.log(`  ${k.padEnd(11)} ${byCat[k].slice(1).join(' / ')}`);

  console.log('\nIndependent realms:');
  const indep = [...w.realms.values()].filter((r) => isRealmAlive(r) && r.liegeId === null && !r.landless);
  const sizeOf = (id: number) => realmSettlements(w, id, true).length;
  indep.sort((a, b) => sizeOf(b.id) - sizeOf(a.id));
  for (const r of indep.slice(0, 20)) {
    const ruler = r.rulerId !== null ? game.ctx.api.characters.fullName(r.rulerId) : '-';
    console.log(
      `  ${game.ctx.api.politics.fullName(r.id).padEnd(34)} ${String(sizeOf(r.id)).padStart(3)} settl, ` +
        `${String(Math.round(realmPop(w, r.id))).padStart(7)} pop, ${r.vassalIds.length} vassals, ` +
        `${r.government}/${r.succession}, stab ${Math.round(r.stability)}, legit ${Math.round(r.legitimacy)}, gold ${Math.round(r.treasury)}, ${ruler}`,
    );
  }
  console.log('\nCultures:');
  const cultures = [...w.cultures.values()].filter((c) => c.extinctTick === null).sort((a, b) => b.population - a.population);
  for (const c of cultures.slice(0, 16)) {
    console.log(
      `  ${c.name.padEnd(14)} pop ${String(Math.round(c.population)).padStart(7)} era ${c.era} ${c.ethos.padEnd(10)} ` +
        `${c.archStyle.padEnd(7)} parent ${c.parentId ?? '-'} innov ${c.innovations.length} trad ${c.traditions.join(',')}`,
    );
  }
  console.log('\nFaiths:');
  const faiths = [...w.religions.values()].filter((r) => r.extinctTick === null).sort((a, b) => b.followers - a.followers);
  for (const r of faiths.slice(0, 16)) {
    console.log(
      `  ${r.name.padEnd(38)} ${String(Math.round(r.followers)).padStart(7)} ${r.kind.padEnd(16)} org ${r.organized ? 'y' : 'n'} ` +
        `fervor ${Math.round(r.fervor)} parent ${r.parentId ?? '-'}`,
    );
  }
  const tiers = [0, 0, 0, 0, 0];
  for (const s of w.settlements.values()) tiers[s.tier]++;
  console.log(`\nSettlement tiers [camp / village / town / city / metropolis]: ${tiers.join(' / ')}`);
  const kinds: Record<string, number> = {};
  const results: Record<string, number> = {};
  for (const x of w.wars.values()) {
    kinds[x.cb.kind] = (kinds[x.cb.kind] ?? 0) + 1;
    results[String(x.result)] = (results[String(x.result)] ?? 0) + 1;
  }
  console.log(`Wars by casus belli: ${JSON.stringify(kinds)}`);
  console.log(`War results: ${JSON.stringify(results)}`);
  console.log('\nWorld-shaking history (importance 3):');
  for (const e of w.chronicle.filter((e) => e.importance === 3).slice(-40)) console.log(`  Y${yr(e.tick)} [${e.category}] ${e.text}`);
  console.log('\nSample of notable history (importance 2, excluding religion flips):');
  const imp2 = w.chronicle.filter((e) => e.importance === 2 && !/ turns from /.test(e.text));
  for (let i = 0; i < imp2.length; i += Math.max(1, Math.floor(imp2.length / 45))) {
    console.log(`  Y${yr(imp2[i].tick)} [${imp2[i].category}] ${imp2[i].text}`);
  }
} else {
  const notable = w.chronicle.filter((e) => e.importance >= 2).slice(-25);
  if (notable.length) {
    console.log('\nRecent notable history:');
    for (const e of notable) console.log(`  Y${yr(e.tick)} [${e.category}] ${e.text}`);
  }
}

const firsts = ERA_NAMES.flatMap((name, e) => (eraFirsts[e] === undefined ? [] : [`${name} Y${eraFirsts[e]}`]));
if (firsts.length) console.log(`First into each age: ${firsts.join(' | ')}`);

if (game.errorCount > 0) {
  console.error(`\n${game.errorCount} system errors. First ones:`);
  for (const e of game.lastErrors.slice(0, 5)) console.error(e);
  process.exit(1);
}

// ASCII preview of a tactical battle:
//   npx tsx src/military/tactical/preview.ts [seed] [preset] [terrain] [everySteps] [attAge] [defAge]
// presets: even | steppe | big | small | horde | archers   terrain: flat | lake | hill | forest | coast

import { Biome, MOUNTAIN_LEVEL } from '../../core/constants';
import type { Battle, Culture, RegimentKind } from '../../core/types';
import { createMil, buildHash } from '../mil';
import { makeCharacter, makeRealm, makeSettlement, setup } from '../testkit';
import { setStepObserver, startAssault, startFieldBattle, tacticalTick } from './index';


const LETTER: Record<RegimentKind, string> = { infantry: 'i', spearmen: 's', archers: 'a', skirmishers: 'k', cavalry: 'c', horse_archers: 'h', guard: 'g' };

function culture(id: number, era: number, ethos: string, traditions: string[], innovations: string[]): Culture {
  return { id, name: `C${id}`, era, ethos, traditions, innovations, extinctTick: null } as unknown as Culture;
}

export function render(b: Battle, w: ReturnType<typeof setup>['world']): string {
  const R = Math.ceil(b.radius) + 1;
  const cols = (R * 2 + 1) * 2;
  const rows = R * 2 + 1;
  const grid: string[][] = [];
  for (let r = 0; r < rows; r++) {
    grid.push([]);
    for (let c = 0; c < cols; c++) {
      const x = b.x - R + c / 2;
      const y = b.y - R + r;
      const d = Math.hypot(x - b.x, y - b.y);
      let ch = ' ';
      if (d <= b.radius) {
        const i = Math.round(y) * w.width + Math.round(x);
        ch = w.biome[i] <= Biome.Lake ? '~' : w.flora[i] >= 2 ? 't' : w.height[i] >= MOUNTAIN_LEVEL ? '^' : '.';
      }
      grid[r].push(ch);
    }
  }
  for (const v of b.volleys) {
    if (v.step < b.step - 3) continue;
    for (const f of [0.35, 0.65]) {
      const x = v.fromX + (v.toX - v.fromX) * f;
      const y = v.fromY + (v.toY - v.fromY) * f;
      const c = Math.round((x - b.x + R) * 2);
      const r = Math.round(y - b.y + R);
      if (grid[r]?.[c] !== undefined && grid[r][c] !== ' ') grid[r][c] = "'";
    }
  }
  for (const reg of b.regiments) {
    if (reg.state === 'gone') continue;
    const c = Math.round((reg.x - b.x + R) * 2);
    const r = Math.round(reg.y - b.y + R);
    if (!grid[r] || grid[r][c] === undefined) continue;
    let ch = LETTER[reg.kind];
    if (reg.side === 0) ch = ch.toUpperCase();
    if (reg.state === 'routing') ch = '!';
    grid[r][c] = ch;
    if (reg.state === 'melee' && grid[r][c + 1] !== undefined) grid[r][c + 1] = '*';
  }
  return grid.map((r) => r.join('').replace(/\s+$/, '')).join('\n');
}

export interface SimOpts {
  seed: number;
  preset: string;
  terrain: string;
  every?: number;
  verbose?: boolean;
  observer?: (b: Battle) => void;
  /** Scale a side's soldiers (for strength tests). */
  attMul?: number;
  defMul?: number;
  /** Put a side in a tech age (0..5) instead of the preset's era. */
  attAge?: number;
  defAge?: number;
  attQuality?: number;
}

export function simulate(o: SimOpts): Battle {
  const { seed, preset, terrain } = o;
  const every = o.every ?? 6;
  const verbose = !!o.verbose;
  const k = setup();
  const w = k.world;
  const ctx = k.game.ctx;
  // rewind the rng to the requested seed deterministically
  for (let i = 0; i < seed * 3; i++) ctx.rng.next();
  const cfg: Record<string, { a: [number, number, string[], string[], string, number]; d: [number, number, string[], string[], string, number] }> = {
    even: { a: [1200, 2, [], ['horse_riding', 'iron_working'], 'warlike', 1.05], d: [1200, 2, [], ['horse_riding', 'iron_working'], 'courtly', 1.05] },
    steppe: { a: [1500, 2, ['horse_lords'], ['horse_riding', 'animal_husbandry'], 'nomadic', 1.1], d: [1500, 3, [], ['iron_working', 'horse_riding'], 'courtly', 1.1] },
    big: { a: [3500, 3, [], ['iron_working', 'horse_riding', 'military_drill'], 'warlike', 1.2], d: [2800, 3, [], ['iron_working', 'horse_riding'], 'stoic', 1.2] },
    small: { a: [120, 1, [], ['bronze_working'], 'warlike', 1], d: [90, 0, [], [], 'communal', 1] },
    horde: { a: [2200, 2, ['horse_lords'], ['horse_riding'], 'nomadic', 1], d: [2200, 2, ['horse_lords'], ['horse_riding'], 'nomadic', 1] },
    archers: { a: [1400, 2, [], ['iron_working'], 'mercantile', 1.1], d: [1400, 1, ['forest_folk'], [], 'seafaring', 1] },
  };
  const c = cfg[preset] ?? cfg.even;
  // era 5 is the last classic one; every era after it is its own tech age
  const eraFor = (age: number | undefined, era: number) => (age === undefined ? era : age + 5);
  w.cultures.set(1, culture(1, eraFor(o.attAge, c.a[1]), c.a[4], c.a[2], c.a[3]));
  w.cultures.set(2, culture(2, eraFor(o.defAge, c.d[1]), c.d[4], c.d[2], c.d[3]));
  const a = makeRealm(w, 1, 'Avaria', { cultureId: 1 });
  const d = makeRealm(w, 2, 'Zulhai', { cultureId: 2 });
  makeSettlement(w, a, 11, 10, 10, { manpower: 0 });
  makeSettlement(w, d, 21, 24, 24, { manpower: 0 });
  makeCharacter(w, 500, 1, Number(process.env.MA ?? 12));
  makeCharacter(w, 501, 2, 8);
  k.commanders.set(1, 500);
  k.commanders.set(2, 501);
  // terrain
  const cx = 24;
  const cy = 24;
  for (let y = cy - 12; y <= cy + 12; y++) {
    for (let x = cx - 12; x <= cx + 12; x++) {
      const i = y * w.width + x;
      if (terrain === 'lake' && Math.hypot(x - cx, y - cy + 2) < 3) w.biome[i] = Biome.Lake;
      if (terrain === 'hill') w.height[i] = 10 + Math.max(0, Math.round((x - cx + 4) / 2));
      if (terrain === 'forest' && x > cx - 2 && x < cx + 3 && Math.abs(y - cy) < 4) w.flora[i] = 3;
      if (terrain === 'coast' && y > cy + 2) w.biome[i] = Biome.Ocean;
    }
  }
  const war = k.mil.declareWar(1, 2, { kind: 'conquest', targetSettlementIds: [21], claimantId: null })!;
  const A = k.mil.spawnArmy({ realmId: 1, x: cx - 1, y: cy, soldiers: Math.round(c.a[0] * (o.attMul ?? 1)), homeSettlementId: 11, warId: war.id });
  const D = k.mil.spawnArmy({ realmId: 2, x: cx, y: cy, soldiers: Math.round(c.d[0] * (o.defMul ?? 1)), homeSettlementId: 21, warId: war.id });
  A.quality = o.attQuality ?? c.a[5];
  D.quality = c.d[5];
  A.state = 'marching';
  const m = createMil(ctx);
  buildHash(m);
  let b: Battle | null;
  if (preset === 'assault') {
    const rs = w.settlements.get(21)!;
    rs.garrison = 80 * (o.defMul ?? 1);
    rs.fortLevel = 3;
    rs.x = 24;
    rs.y = 24;
    D.soldiers = 0;
    w.armies.delete(D.id);
    A.x = 21;
    A.px = 21;
    A.state = 'sieging';
    b = startAssault(m, [A], rs, war, 'attacker');
  } else b = startFieldBattle(m, A, D, war);
  if (!b) throw new Error('no battle');
  if (verbose) console.log(`${b.name} r=${b.radius.toFixed(1)} regs=${b.regiments.length} men ${b.sides[0].startMen} vs ${b.sides[1].startMen}  plans ${JSON.stringify((w.ext.military.tac.battles[b.id] as any).plan)}`);
  if (verbose) for (const r of b.regiments) console.log(`  side${r.side} ${LETTER[r.kind]} ${r.name} men ${r.men} f=${r.frontage.toFixed(2)}${r.hasGeneral ? ' [general]' : ''}`);
  if (verbose) setStepObserver((bb) => {
    if (bb.step % every !== 0 && bb.phase !== 'over') return;
    const st = (s: number) => {
      let men = 0;
      let rt = 0;
      for (const r of bb.regiments) {
        if (r.side !== s || r.state === 'gone') continue;
        men += r.men;
        if (r.state === 'routing') rt += r.men;
      }
      return `${men} (${rt} routing)`;
    };
    console.log(`\n--- step ${bb.step} day ${(bb.step / 6).toFixed(1)} ${bb.phase} | A ${st(0)} | D ${st(1)} | losses ${bb.sides[0].losses}/${bb.sides[1].losses}`);
    console.log(render(bb, w));
  });
  if (o.observer) setStepObserver(o.observer);
  for (let day = 0; day < 40 && b.endTick === null; day++) {
    w.tick++;
    buildHash(m);
    tacticalTick(m);
  }
  setStepObserver(null);
  if (verbose) {
    console.log(`\nRESULT winner=${b.winner} steps=${b.step} days=${(b.step / 6).toFixed(1)} lossesA=${b.sides[0].losses}/${b.sides[0].startMen} lossesD=${b.sides[1].losses}/${b.sides[1].startMen}`);
    for (const r of b.regiments) console.log(`  side${r.side} ${r.name}: ${r.men}/${r.startMen} kills ${r.kills} state ${r.state}`);
  }
  return b;
}

export interface MatchStats {
  n: number;
  /** Battles won by side 0, the attacker. */
  wins: number;
  days: number;
  daysRange: [number, number];
  winnerLoss: number;
  winnerRange: [number, number];
  loserLoss: number;
  loserRange: [number, number];
  /** Mean share lost by side 0 and side 1. */
  sideLoss: [number, number];
  /** Battles that ran into the step cap. */
  timeouts: number;
}

/** Fight the same matchup over seeds 1..n. Ranges are the 10th and 90th percentiles. */
export function matchup(o: Omit<SimOpts, 'seed'>, n: number): MatchStats {
  let wins = 0;
  let timeouts = 0;
  const dur: number[] = [];
  const winL: number[] = [];
  const loseL: number[] = [];
  const side: [number[], number[]] = [[], []];
  for (let seed = 1; seed <= n; seed++) {
    const b = simulate({ ...o, seed });
    const w = b.winner ?? 0;
    if (w === 0) wins++;
    const frac = (s: number) => b.sides[s].losses / Math.max(1, b.sides[s].startMen);
    side[0].push(frac(0));
    side[1].push(frac(1));
    winL.push(frac(w));
    loseL.push(frac(1 - w));
    dur.push(b.step / 6);
    if (b.endTick === null || b.step >= 150) timeouts++;
  }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
  const range = (a: number[]): [number, number] => [q(a, 0.1), q(a, 0.9)];
  return {
    n,
    wins,
    days: avg(dur),
    daysRange: range(dur),
    winnerLoss: avg(winL),
    winnerRange: range(winL),
    loserLoss: avg(loseL),
    loserRange: range(loseL),
    sideLoss: [avg(side[0]), avg(side[1])],
    timeouts,
  };
}

if (/preview.ts$/.test(process.argv[1] ?? '')) {
  const age = (i: number) => (process.argv[i] ? Number(process.argv[i]) : undefined);
  simulate({ seed: Number(process.argv[2] ?? 1), preset: process.argv[3] ?? 'even', terrain: process.argv[4] ?? 'flat', every: Number(process.argv[5] ?? 6), attAge: age(6), defAge: age(7) ?? age(6), verbose: true });
}

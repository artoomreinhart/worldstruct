// Throwaway visual check: npx tsx src/worldgen/preview.ts [seed] [layout] [size] [--ansi] [--height] [--step=2]
import { Biome, MOUNTAIN_LEVEL, SEA_LEVEL } from '../core/constants';
import { createGame } from '../core/game';
import { stubApi } from '../core/stub';
import { createEmptyWorld } from '../core/world';
import { install } from './index';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const seed = +(args[0] ?? 1);
const layout = (args[1] ?? 'continents') as any;
const size = args[2] ?? 'small';
const [W, H] = size === 'large' ? [384, 256] : size === 'medium' ? [288, 192] : [192, 128];
const step = +(flags.find((f) => f.startsWith('--step='))?.slice(7) ?? 1);
const ansi = flags.includes('--ansi');
const showH = flags.includes('--height');
const showRes = flags.includes('--res');

const world = createEmptyWorld(seed, W, H);
const game = createGame(world, [
  (ctx) => {
    for (const k of ['society', 'culture', 'religion', 'characters', 'politics', 'military', 'powers'])
      (ctx.api as any)[k] = stubApi(k);
  },
  install,
]);
const t0 = performance.now();
game.ctx.api.worldgen.generate(world, { layout });
const ms = performance.now() - t0;

const CH: Record<number, string> = {
  [Biome.Ocean]: ' ', [Biome.Coast]: '.', [Biome.Lake]: 'o', [Biome.Beach]: ',',
  [Biome.Grassland]: '"', [Biome.Forest]: 'f', [Biome.Rainforest]: 'R', [Biome.Savanna]: 's',
  [Biome.Desert]: 'd', [Biome.Steppe]: ':', [Biome.Taiga]: 't', [Biome.Tundra]: '_',
  [Biome.Ice]: '*', [Biome.Mountain]: '^', [Biome.Swamp]: '%', [Biome.Wasteland]: 'W',
};
const COL: Record<number, number> = {
  [Biome.Ocean]: 17, [Biome.Coast]: 25, [Biome.Lake]: 33, [Biome.Beach]: 223, [Biome.Grassland]: 70,
  [Biome.Forest]: 22, [Biome.Rainforest]: 28, [Biome.Savanna]: 142, [Biome.Desert]: 221, [Biome.Steppe]: 107,
  [Biome.Taiga]: 29, [Biome.Tundra]: 109, [Biome.Ice]: 255, [Biome.Mountain]: 240, [Biome.Swamp]: 65, [Biome.Wasteland]: 130,
};
const lines: string[] = [];
for (let y = 0; y < H; y += step * 2) {
  let line = '';
  for (let x = 0; x < W; x += step) {
    const i = y * W + x;
    let c = CH[world.biome[i]];
    if (showH && world.biome[i] > Biome.Lake) c = String.fromCharCode(world.height[i] < 10 ? 48 + world.height[i] : 55 + world.height[i]);
    if (showRes && world.resource[i]) c = 'abcdefghijklmnop'[world.resource[i]];
    if (world.river[i] && world.biome[i] > Biome.Lake) c = world.river[i] === 3 ? '#' : world.river[i] === 2 ? '=' : '~';
    line += ansi ? `\x1b[48;5;${COL[world.biome[i]]}m${c}\x1b[0m` : c;
  }
  lines.push(line);
}
console.log(lines.join('\n'));

const n = W * H;
const hist = new Array(16).fill(0);
let land = 0;
let mount = 0;
let rivers = 0;
let res = 0;
let d0 = 0;
let d1 = 0;
let dBig = 0;
let pairs = 0;
let maxH = 0;
for (let i = 0; i < n; i++) {
  hist[world.biome[i]]++;
  if (world.height[i] >= SEA_LEVEL) land++;
  if (world.height[i] >= MOUNTAIN_LEVEL) mount++;
  if (world.river[i]) rivers++;
  if (world.resource[i]) res++;
  maxH = Math.max(maxH, world.height[i]);
  const x = i % W;
  if (x < W - 1 && world.height[i] >= SEA_LEVEL && world.height[i + 1] >= SEA_LEVEL) {
    const d = Math.abs(world.height[i] - world.height[i + 1]);
    pairs++;
    if (d === 0) d0++;
    else if (d === 1) d1++;
    else if (d >= 2) dBig++;
  }
}
console.log(`seed ${seed} ${layout} ${W}x${H}  ${ms.toFixed(0)}ms  land ${(land / n).toFixed(3)}  mountain(h>=20) ${(mount / land).toFixed(3)}  maxH ${maxH}`);
console.log(`rivers ${(rivers / land).toFixed(3)} res ${(res / land).toFixed(3)}  step0 ${(d0 / pairs).toFixed(2)} step1 ${(d1 / pairs).toFixed(2)} step2+ ${(dBig / pairs).toFixed(2)}`);
console.log(Object.entries(Biome).map(([k, v]) => `${k}:${hist[v as number]}`).join(' '));
const sites = game.ctx.api.worldgen.findSpawnSites(10, 14);
console.log('sites', JSON.stringify(sites), sites?.map((s) => game.ctx.api.worldgen.habitability(s.x, s.y).toFixed(2)).join(' '));

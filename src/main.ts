// Browser entry: owns the current Game, the renderer, the UI and the frame loop.

import type { App, UiHandle, VisitPlaceOpts } from './core/app';
import { SEA_LEVEL, SPEEDS } from './core/constants';
import { clampWorldDim, loadGame, newGame, suggestTribes, WORLD_SIZES, type Game, type NewGameOpts } from './core/game';
import { builtinMap } from './core/maps';
import { deleteSave, listSaves, loadFromSlot, saveToSlot } from './core/save';
import { latLonToTile, parseTerrainMap, type TerrainData } from './core/terrain';
import type { RendererApi } from './core/api';
import { convertArnisWorld, type ArnisMeta } from './earth/arnis';
import { buildPlace, searchPlaces } from './earth/place';
import { SIM_MODULES } from './modules';
import { createRenderer } from './render';
import { mountUI } from './ui';

const viewport = document.getElementById('viewport')!;
const uiRoot = document.getElementById('ui')!;

let game: Game;
let renderer: RendererApi | null = null;
let ui: UiHandle | null = null;
let speed = 1;
let watchTps: number | null = null;
let tickDebt = 0;
let fps = 60;
let tps = 0;
let tickCounter = 0;
let tickWindow = 0;

const randomSeed = (): number => Math.floor(Math.random() * 2 ** 31);

/** Read a built-in map file that ships next to the page. */
async function fetchMap(file: string): Promise<TerrainData> {
  const res = await fetch(new URL(file, document.baseURI));
  if (!res.ok) throw new Error(`Could not read ${file} (${res.status}).`);
  return parseTerrainMap(new Uint8Array(await res.arrayBuffer()));
}

async function mapGame(mapId: string, opts: Partial<NewGameOpts> = {}): Promise<Game> {
  const map = builtinMap(mapId);
  if (!map) throw new Error(`There is no built-in map called "${mapId}".`);
  const terrain = await fetchMap(map.file);
  return newGame(
    {
      seed: opts.seed ?? randomSeed(),
      width: terrain.width,
      height: terrain.rows,
      tribes: opts.tribes ?? map.tribes,
      name: opts.name ?? terrain.name ?? map.name,
      startEra: opts.startEra,
      sandbox: opts.sandbox,
      worldgen: { terrain },
    },
    SIM_MODULES,
  );
}

/** Temperature and moisture of a spot on the real Earth, read off the small Earth map. */
async function climateAt(lat: number, lon: number): Promise<{ temperature: number; moisture: number } | undefined> {
  try {
    const earth = await fetchMap(builtinMap('earth-small')!.file);
    const at = latLonToTile({ geo: earth.geo, width: earth.width, height_: earth.rows }, lat, lon);
    if (!at) return undefined;
    const cx = Math.floor(at.x);
    const cy = Math.max(0, Math.min(earth.rows - 1, Math.floor(at.y)));
    // the nearest land tile: a harbour town may sit on a sea tile of the coarse world map
    for (let r = 0; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const y = cy + dy;
          if (y < 0 || y >= earth.rows) continue;
          const i = y * earth.width + ((((cx + dx) % earth.width) + earth.width) % earth.width);
          if (earth.elevation[i] >= SEA_LEVEL && !earth.lake[i]) return { temperature: earth.temperature[i], moisture: earth.moisture[i] };
        }
      }
    }
  } catch (err) {
    console.warn('[place] no climate from the Earth map', err);
  }
  return undefined;
}

let engine: Promise<'arnis' | 'tiles'> | null = null;
/** Is the Arnis bridge (scripts/arnis-plugin.ts) answering on this server? */
function placeEngine(): Promise<'arnis' | 'tiles'> {
  engine ??= fetch(new URL('api/arnis/status', document.baseURI))
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { available?: boolean } | null) => (j?.available ? ('arnis' as const) : ('tiles' as const)))
    .catch(() => 'tiles' as const);
  return engine;
}

function blockGame(terrain: TerrainData, opts: { tribes?: number; startEra?: number; sandbox?: boolean }): Game {
  return newGame(
    { seed: randomSeed(), width: terrain.width, height: terrain.rows, tribes: opts.tribes ?? 0, name: terrain.name, startEra: opts.startEra ?? 8, sandbox: opts.sandbox, worldgen: { terrain } },
    SIM_MODULES,
  );
}

/** A real place built block for block: Arnis generates it on this machine, we convert its world. */
async function arnisGame(opts: VisitPlaceOpts, onProgress?: (text: string) => void): Promise<Game> {
  const scale = opts.metersPerTile >= 2 ? 0.5 : 1;
  onProgress?.('Arnis is building the place…');
  const res = await fetch(new URL('api/arnis/generate', document.baseURI), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat: opts.lat, lon: opts.lon, size: Math.max(64, Math.min(1024, opts.size)), scale }),
  });
  const made = (await res.json()) as { id: string; meta: ArnisMeta; regions: string[]; error?: string };
  if (!res.ok || made.error) throw new Error(made.error || `Arnis could not build that place (${res.status}).`);
  const regions: Uint8Array[] = [];
  for (const name of made.regions) {
    onProgress?.(`Fetching the world… ${regions.length + 1} / ${made.regions.length}`);
    const file = await fetch(new URL(`api/arnis/world/${made.id}/${name}`, document.baseURI));
    if (!file.ok) throw new Error(`Could not read the generated world (${file.status}).`);
    regions.push(new Uint8Array(await file.arrayBuffer()));
  }
  const terrain = await convertArnisWorld(made.meta, regions, { climate: await climateAt(opts.lat, opts.lon), label: opts.name, onProgress });
  onProgress?.('Founding the world…');
  await new Promise((r) => setTimeout(r, 30));
  return blockGame(terrain, opts);
}

/** An Arnis world folder picked by the player. */
async function importedGame(files: File[], onProgress?: (text: string) => void): Promise<Game> {
  const path = (f: File): string => ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, '/');
  const metaFile = files.find((f) => /(^|\/)metadata\.json$/.test(path(f)));
  const regionFiles = files.filter((f) => /(^|\/)region\/r\.-?\d+\.-?\d+\.mca$/.test(path(f)));
  if (!metaFile || !regionFiles.length) throw new Error('That folder is not an Arnis world: it needs metadata.json and a region folder.');
  const meta = JSON.parse(await metaFile.text()) as ArnisMeta;
  const regions: Uint8Array[] = [];
  for (const f of regionFiles) regions.push(new Uint8Array(await f.arrayBuffer()));
  const lat = (meta.minGeoLat + meta.maxGeoLat) / 2;
  const lon = (meta.minGeoLon + meta.maxGeoLon) / 2;
  const terrain = await convertArnisWorld(meta, regions, { climate: await climateAt(lat, lon), onProgress });
  onProgress?.('Founding the world…');
  await new Promise((r) => setTimeout(r, 30));
  return blockGame(terrain, {});
}

async function placeGame(opts: VisitPlaceOpts, onProgress?: (text: string) => void): Promise<Game> {
  if (opts.metersPerTile <= 2 && (await placeEngine()) === 'arnis') return arnisGame(opts, onProgress);
  opts = { ...opts, metersPerTile: Math.max(4, opts.metersPerTile) };
  const climate = await climateAt(opts.lat, opts.lon);
  const { terrain, stats } = await buildPlace({
    lat: opts.lat,
    lon: opts.lon,
    metersPerTile: opts.metersPerTile,
    size: opts.size,
    label: opts.name,
    climate,
    onProgress,
  });
  console.info('[place] built', stats);
  // the spot that was asked for (a searched address) says so when pointed at
  if (opts.name && terrain.labels) {
    const centre = Math.floor(terrain.rows / 2) * terrain.width + Math.floor(terrain.width / 2);
    terrain.labels.names[centre] = `📍 ${opts.name}${terrain.labels.names[centre] ? ' · ' + terrain.labels.names[centre] : ''}`;
  }
  onProgress?.('Founding the world…');
  await new Promise((r) => setTimeout(r, 30)); // let the message paint before the long synchronous part
  return newGame(
    {
      seed: randomSeed(),
      width: terrain.width,
      height: terrain.rows,
      tribes: opts.tribes ?? 0,
      name: terrain.name,
      startEra: opts.startEra ?? 8,
      sandbox: opts.sandbox,
      worldgen: { terrain },
    },
    SIM_MODULES,
  );
}

/** A real place opens looking at its centre — the spot that was asked for — from close up. */
function lookAtCentre(): void {
  const { width, height_ } = game.world;
  const asked = new URLSearchParams(location.search).get('zoom');
  const zoom = asked !== null && asked !== '' ? Number(asked) : game.world.ext.voxels ? 3 : 5;
  renderer?.setCamera({ x: width / 2, y: height_ / 2, zoom });
  renderer?.focus(Math.floor(width / 2), Math.floor(height_ / 2), true);
}

const app: App = {
  get ctx() {
    return game.ctx;
  },
  get game() {
    return game;
  },
  getSpeed: () => speed,
  setSpeed(i) {
    speed = Math.max(0, Math.min(SPEEDS.length - 1, i | 0));
    tickDebt = 0;
  },
  setWatchSpeed(tps) {
    watchTps = tps !== null && tps > 0 ? tps : null;
    tickDebt = 0;
  },
  getWatchSpeed: () => watchTps,
  newGame(opts) {
    start(newGame(opts, SIM_MODULES));
  },
  async newGameOnMap(mapId, opts) {
    start(await mapGame(mapId, opts));
  },
  async visitPlace(opts, onProgress) {
    start(await placeGame(opts, onProgress));
    lookAtCentre();
  },
  searchPlaces,
  placeEngine,
  async importArnisWorld(files, onProgress) {
    start(await importedGame(files, onProgress));
    lookAtCentre();
  },
  save: (slot) => saveToSlot(slot, game.world),
  async load(slot) {
    try {
      const world = await loadFromSlot(slot);
      if (!world) return false;
      start(loadGame(world, SIM_MODULES));
      return true;
    } catch (err) {
      console.error('[load] failed', err);
      return false;
    }
  },
  listSaves,
  deleteSave,
  perf: () => ({ fps, tps }),
};

function start(next: Game): void {
  ui?.dispose();
  renderer?.dispose();
  viewport.replaceChildren();
  uiRoot.replaceChildren();
  game = next;
  tickDebt = 0;
  watchTps = null;
  renderer = createRenderer(game.ctx);
  game.ctx.renderer = renderer;
  renderer.mount(viewport);
  ui = mountUI(uiRoot, app);
  // Debug handle for the console.
  (window as any).worldstruct = { app, game, world: game.world, ctx: game.ctx };
}

function defaultOpts(): NewGameOpts {
  const params = new URLSearchParams(location.search);
  const size = (params.get('size') as keyof typeof WORLD_SIZES) || 'medium';
  const preset = WORLD_SIZES[size] ?? WORLD_SIZES.medium;
  // ?w=600&h=400 asks for a custom size (64..1024 per side); &tribes= overrides the number of peoples
  const custom = params.has('w') || params.has('h');
  const width = custom ? clampWorldDim(Number(params.get('w') ?? preset.width)) : preset.width;
  const height = custom ? clampWorldDim(Number(params.get('h') ?? preset.height)) : preset.height;
  const dims = { width, height, tribes: Number(params.get('tribes')) || (custom ? suggestTribes(width, height) : preset.tribes) };
  const seed = Number(params.get('seed')) || Math.floor(Math.random() * 2 ** 31);
  const startEra = Number(params.get('era')) || 0;
  return { seed, width: dims.width, height: dims.height, tribes: dims.tribes, startEra, name: 'Terra Nova' };
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fps += (1 / Math.max(dt, 1e-4) - fps) * 0.05;

  // Run as many sim ticks as the speed asks for, within a time budget so rendering never starves.
  // The faster speeds give the sim more of each frame (about 30 fps instead of 60); the top speed has no
  // target rate and simply fills its budget.
  const rate = speed === 0 ? 0 : (watchTps ?? SPEEDS[speed]);
  const unlimited = rate === Infinity;
  tickDebt = unlimited ? 1 : Math.min(tickDebt + rate * dt, rate * 0.25 + 1);
  const deadline = performance.now() + (unlimited ? 30 : rate > 150 ? 24 : 12);
  // (the tick cap guards against a clock that does not advance, as in some automated browsers)
  for (let n = 0; tickDebt >= 1; n++) {
    game.step();
    if (!unlimited) tickDebt -= 1;
    tickCounter++;
    if (performance.now() > deadline || n >= 600) {
      tickDebt = Math.min(tickDebt, 1);
      break;
    }
  }
  tickWindow += dt;
  if (tickWindow >= 1) {
    tps = tickCounter / tickWindow;
    tickCounter = 0;
    tickWindow = 0;
  }

  renderer?.render(dt);
  ui?.update(dt);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => renderer?.resize());

// Dev/testing URL params: ?seed=42&size=small|medium|large&ff=120 (fast-forward N years before the
// first frame) &speed=0..4 (initial speed index). ?map=earth|earth-small opens on a built-in map;
// ?place=48.853,2.35 (&mpt=8 metres per tile, &psize=512 tiles) opens on a real place.
{
  const params = new URLSearchParams(location.search);
  let first: Game | null = null;
  let place = false;
  try {
    const at = (params.get('place') ?? '').split(',').map(Number);
    if (params.has('map')) {
      first = await mapGame(params.get('map')!, { seed: Number(params.get('seed')) || undefined, tribes: Number(params.get('tribes')) || undefined, startEra: Number(params.get('era')) || 0 });
    } else if (at.length === 2 && at.every(Number.isFinite)) {
      first = await placeGame({ lat: at[0], lon: at[1], metersPerTile: Number(params.get('mpt')) || 1, size: Number(params.get('psize')) || 512, tribes: Number(params.get('tribes')) || 0 });
      place = true;
    }
  } catch (err) {
    console.error('[boot] could not open the requested map, starting an invented world instead', err);
  }
  first ??= newGame(defaultOpts(), SIM_MODULES);
  const ffYears = Math.max(0, Math.min(2000, Number(params.get('ff')) || 0));
  for (let i = 0; i < ffYears * 360; i++) first.step();
  if (params.has('speed')) speed = Math.max(0, Math.min(SPEEDS.length - 1, Number(params.get('speed')) | 0));
  // ?ffbattle=200 keeps simulating (up to 60 more years) until a battle with at least that many men
  // has reached the clash, then opens the game looking at it (&zoom=0..7, default 6).
  const minMen = Number(params.get('ffbattle')) || 0;
  let found: { id: number; x: number; y: number } | null = null;
  if (minMen > 0) {
    for (let i = 0; i < 60 * 360 && !found; i++) {
      first.step();
      for (const b of first.world.battles.values()) {
        const men = b.sides[0].startMen + b.sides[1].startMen;
        if (b.endTick === null && b.phase === 'clash' && men >= minMen) found = { id: b.id, x: b.x, y: b.y };
      }
    }
  }
  start(first);
  if (place) lookAtCentre();
  const view = renderer as RendererApi | null;
  if (found && view) {
    view.setCamera({ x: found.x, y: found.y, zoom: params.has('zoom') ? Number(params.get('zoom')) : 6 });
    view.focus(found.x, found.y, true);
    view.setSelection({ type: 'battle', id: found.id });
  }
  // ?look=peak opens looking at the highest mountain, ?look=city at the largest city (&zoom=0..7).
  const look = params.get('look');
  if ((look === 'peak' || look === 'city') && view) {
    const { width, height, settlements } = first.world;
    let top = 0;
    for (let i = 1; i < height.length; i++) if (height[i] > height[top]) top = i;
    let x = top % width;
    let y = Math.floor(top / width);
    if (look === 'city') {
      const city = [...settlements.values()].sort((p, q) => q.pop - p.pop)[0];
      if (city) ({ x, y } = city);
    }
    view.setCamera({ x, y, zoom: params.has('zoom') ? Number(params.get('zoom')) : look === 'city' ? 6 : 3 });
    view.focus(x, y, true);
  }
}
requestAnimationFrame(frame);

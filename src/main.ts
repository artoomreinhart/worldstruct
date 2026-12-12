// Browser entry: owns the current Game, the renderer, the UI and the frame loop.

import type { App, UiHandle, VisitPlaceOpts } from './core/app';
import { FrameClock } from './clock';
import type { BattleTrial } from './core/trial';
import { stageBattle } from './trial';
import { launchOptions } from './launch';
import { DAYS_PER_YEAR, SEA_LEVEL, SPEEDS } from './core/constants';
import { loadGame, newGame, type Game, type NewGameOpts } from './core/game';
import { builtinMap } from './core/maps';
import { deleteSave, listSaves, readSlot, saveToSlot, type SavedView } from './core/save';
import { latLonToTile, parseTerrainMap, type TerrainData } from './core/terrain';
import type { RendererApi } from './core/api';
import type { ArnisMeta } from './earth/arnis';
import { SIM_MODULES } from './modules';
import { createRenderer } from './render';
import { mountUI } from './ui';

const viewport = document.getElementById('viewport')!;
const uiRoot = document.getElementById('ui')!;

let game: Game;
let trial: BattleTrial | null = null;
let renderer: RendererApi | null = null;
let ui: UiHandle | null = null;
let speed = 1;
let watchTps: number | null = null;
const clock = new FrameClock();
const loading = document.getElementById('loading')!;
const loadingText = document.getElementById('loading-text')!;
const loadingAction = document.getElementById('loading-action') as HTMLButtonElement;
let graphicsLost = false;
const progress = (message: string): void => { loadingText.textContent = message; };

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

// Fetch the importers only when visiting or opening a real place.
async function blockTools() {
  const [{ convertArnisWorld }, { fetchAerialPhoto }] = await Promise.all([import('./earth/arnis'), import('./earth/photo')]);
  return { convertArnisWorld, fetchAerialPhoto };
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
  const { convertArnisWorld, fetchAerialPhoto } = await blockTools();
  const terrain = await convertArnisWorld(made.meta, regions, { climate: await climateAt(opts.lat, opts.lon), label: opts.name, onProgress, photo: fetchAerialPhoto });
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
  const { convertArnisWorld, fetchAerialPhoto } = await blockTools();
  const terrain = await convertArnisWorld(meta, regions, { climate: await climateAt(lat, lon), onProgress, photo: fetchAerialPhoto });
  onProgress?.('Founding the world…');
  await new Promise((r) => setTimeout(r, 30));
  return blockGame(terrain, {});
}

async function placeGame(opts: VisitPlaceOpts, onProgress?: (text: string) => void): Promise<Game> {
  if (opts.metersPerTile <= 2 && (await placeEngine()) === 'arnis') return arnisGame(opts, onProgress);
  opts = { ...opts, metersPerTile: Math.max(4, opts.metersPerTile) };
  const [{ buildPlace }, climate] = await Promise.all([import('./earth/place'), climateAt(opts.lat, opts.lon)]);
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
    clock.clearDebt();
  },
  setWatchSpeed(tps) {
    watchTps = tps !== null && tps > 0 ? tps : null;
    clock.clearDebt();
  },
  getWatchSpeed: () => watchTps,
  stageBattle(settings, container) {
    trial?.dispose();
    trial = stageBattle(settings, container, () => {
      trial = null;
      clock.reset();
    });
    clock.reset();
    return trial;
  },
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
  async searchPlaces(query) {
    return (await import('./earth/place')).searchPlaces(query);
  },
  placeEngine,
  async importArnisWorld(files, onProgress) {
    start(await importedGame(files, onProgress));
    lookAtCentre();
  },
  save: (slot) => saveToSlot(slot, game.world, renderer ? { camera: renderer.getCamera(), mode: renderer.getMapMode() } : undefined),
  async load(slot) {
    try {
      const saved = await readSlot(slot);
      if (!saved) return false;
      start(loadGame(saved.world, SIM_MODULES), saved.view);
      return true;
    } catch (err) {
      console.error('[load] failed', err);
      return false;
    }
  },
  listSaves,
  deleteSave,
  perf: () => ({ fps: clock.fps, tps: clock.tps }),
};

function start(next: Game, view?: SavedView): void {
  ui?.dispose();
  renderer?.dispose();
  viewport.replaceChildren();
  uiRoot.replaceChildren();
  game = next;
  graphicsLost = false;
  clock.reset();
  watchTps = null;
  renderer = createRenderer(game.ctx);
  game.ctx.renderer = renderer;
  renderer.mount(viewport);
  const canvas = renderer.canvas();
  canvas.addEventListener('webglcontextlost', event => {
    if (canvas !== renderer?.canvas()) return;
    event.preventDefault();
    graphicsLost = true;
    clock.reset();
    progress('Graphics interrupted. Your world is paused while the view reconnects…');
    loading.hidden = false;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (canvas !== renderer?.canvas()) return;
    graphicsLost = false;
    clock.reset();
    renderer.resize();
  });
  if (view) {
    renderer.setCamera(view.camera);
    renderer.setMapMode(view.mode);
  }
  ui = mountUI(uiRoot, app);
  // Debug handle for the console.
  (window as any).worldstruct = { app, game, world: game.world, ctx: game.ctx };
}

// Stop on the exact day a watched battle ends, even at unrestricted speed.
const reviewingBattle = () => !!renderer?.battleTimeline();

function frame(now: number): void {
  if (!document.hidden && trial) {
    // The sandbox owns the frame. The campaign stays mounted and completely still.
    const dt = clock.advance(now, 0, game.step);
    trial.renderer.render(dt, trial.rate);
    trial.onFrame?.();
  } else if (!document.hidden && !graphicsLost) {
    const rate = speed === 0 ? 0 : (watchTps ?? SPEEDS[speed]);
    const dt = clock.advance(now, reviewingBattle() ? 0 : rate, game.step, reviewingBattle);
    renderer?.render(dt, rate);
    ui?.update(dt);
    if (!loading.hidden) loading.hidden = true;
  }
  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => clock.reset());
window.addEventListener('resize', () => { if (!graphicsLost) renderer?.resize(); });

// Dev/testing URL params: ?seed=42&size=small|medium|large&ff=120 (fast-forward N years before the
// first frame) &speed=0..9 (initial speed index). ?map=earth|earth-small opens on a built-in map;
// ?place=48.853,2.35 (&mpt=8 metres per tile, &psize=512 tiles) opens on a real place.
async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const opts = launchOptions(params, randomSeed);
  let first: Game | null = null;
  let place = false;
  try {
    const at = (params.get('place') ?? '').split(',').map(Number);
    if (params.has('map')) {
      progress('Charting the continents…');
      first = await mapGame(params.get('map')!, opts.map);
    } else if (at.length === 2 && at.every(Number.isFinite)) {
      first = await placeGame({ lat: at[0], lon: at[1], metersPerTile: Number(params.get('mpt')) || 1, size: Number(params.get('psize')) || 512, ...opts.place }, progress);
      place = true;
    }
  } catch (err) {
    console.error('[boot] could not open the requested map, starting an invented world instead', err);
  }
  first ??= newGame(opts.generated, SIM_MODULES);
  const ffYears = Math.max(0, Math.min(2000, Number(params.get('ff')) || 0));
  // Yield between batches so years of pre-simulation never leave a frozen page.
  let stopped = false, nextPaint = 0;
  loadingAction.onclick = () => { stopped = true; };
  const showProgress = async (text: string): Promise<void> => {
    loadingAction.hidden = false;
    progress(text);
    await new Promise(resolve => setTimeout(resolve, 0));
    nextPaint = performance.now() + 100;
  };
  for (let i = 0; !stopped && i < ffYears * DAYS_PER_YEAR; i++) {
    first.step();
    if (!(i % 32) && performance.now() > nextPaint) await showProgress('Simulating year ' + (1 + Math.floor(i / DAYS_PER_YEAR)) + ' of ' + Math.ceil(ffYears) + '…');
  }
  if (params.has('speed')) speed = Math.max(0, Math.min(SPEEDS.length - 1, Number(params.get('speed')) | 0));
  // ?ffbattle=200 keeps simulating (up to 60 more years) until a battle with at least that many men
  // has reached the clash, then opens the game looking at it (&zoom=0..9, default 6).
  const minMen = Number(params.get('ffbattle')) || 0;
  let found: { id: number; x: number; y: number } | null = null;
  if (minMen > 0) {
    for (let i = 0; i < 60 * DAYS_PER_YEAR && !found && !stopped; i++) {
      first.step();
      if (!(i % 32) && performance.now() > nextPaint) await showProgress('Looking for a battle in year ' + (1 + Math.floor(first.world.tick / DAYS_PER_YEAR)) + '…');
      for (const b of first.world.battles.values()) {
        const men = b.sides[0].startMen + b.sides[1].startMen;
        if (b.endTick === null && b.phase === 'clash' && men >= minMen) found = { id: b.id, x: b.x, y: b.y };
      }
    }
  }
  loadingAction.hidden = true;
  loadingAction.onclick = null;
  progress('Building the first view…');
  start(first);
  if (place) lookAtCentre();
  const view = renderer as RendererApi | null;
  if (view && !found && !place && params.has('zoom')) view.setCamera({ zoom: Number(params.get('zoom')) });
  if (found && view) {
    view.setCamera({ x: found.x, y: found.y, zoom: params.has('zoom') ? Number(params.get('zoom')) : 6 });
    view.focus(found.x, found.y, true);
    view.setSelection({ type: 'battle', id: found.id });
  }
  // ?look=peak opens looking at the highest mountain, ?look=city at the largest city (&zoom=0..9).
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
  requestAnimationFrame(frame);
}

void boot().catch(error => {
  console.error('[boot] failed', error);
  const message = String(error?.message ?? error);
  progress(/WebGL/i.test(message) ? 'Worldstruct needs WebGL 2. Check that graphics acceleration is available in this browser.' : 'Could not open this world. ' + message);
  document.getElementById('loading-track')!.hidden = true;
  loadingAction.textContent = 'Try again';
  loadingAction.onclick = () => location.reload();
  loadingAction.hidden = false;
});

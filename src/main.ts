// Browser entry: owns the current Game, the renderer, the UI and the frame loop.

import type { App, UiHandle } from './core/app';
import { SPEEDS } from './core/constants';
import { loadGame, newGame, WORLD_SIZES, type Game, type NewGameOpts } from './core/game';
import { deleteSave, listSaves, loadFromSlot, saveToSlot } from './core/save';
import type { RendererApi } from './core/api';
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
  const dims = WORLD_SIZES[size] ?? WORLD_SIZES.medium;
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
  const rate = speed === 0 ? 0 : (watchTps ?? SPEEDS[speed]);
  tickDebt = Math.min(tickDebt + rate * dt, rate * 0.25 + 1);
  const deadline = performance.now() + 12;
  while (tickDebt >= 1) {
    game.step();
    tickDebt -= 1;
    tickCounter++;
    if (performance.now() > deadline) {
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
// first frame) &speed=0..4 (initial speed index).
{
  const params = new URLSearchParams(location.search);
  const first = newGame(defaultOpts(), SIM_MODULES);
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

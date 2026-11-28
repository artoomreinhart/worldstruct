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
  return { seed, width: dims.width, height: dims.height, tribes: dims.tribes, name: 'Terra Nova' };
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  fps += (1 / Math.max(dt, 1e-4) - fps) * 0.05;

  // Run as many sim ticks as the speed asks for, within a time budget so rendering never starves.
  tickDebt = Math.min(tickDebt + SPEEDS[speed] * dt, SPEEDS[speed] * 0.25 + 1);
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
start(newGame(defaultOpts(), SIM_MODULES));
requestAnimationFrame(frame);

import { createGame } from './core/game';
import type { BattleTrial, TrialSettings, TrialMoment } from './core/trial';
import { createEmptyWorld } from './core/world';
import { prepareBattleTrial } from './military/trial';
import { SIM_MODULES } from './modules';
import { createRenderer } from './render';
import { paintBattlefield } from './worldgen/battlefield';

/** The temporary field has its own events, RNG, map layers, and WebGL resources.
 * Record it up front so seeking is possible from deployment, without stepping the user's game. */
export function stageBattle(settings: TrialSettings, host: HTMLElement, closed: () => void): BattleTrial {
  const world = createEmptyWorld(settings.seed, 72, 72, 'Battle Sandbox');
  paintBattlefield(world, settings.terrain);
  const { ctx } = createGame(world, SIM_MODULES);
  const { battle, run } = prepareBattleTrial(ctx, settings);
  const renderer = createRenderer(ctx);
  ctx.renderer = renderer;
  const moments: TrialMoment[] = [{ step: 0, title: 'Deployment' }];
  let contact = false, retreat = false;
  ctx.events.on('battleStep', current => {
    if (current.endTick !== null) {
      moments.push({ step: current.step, title: 'Result' });
    } else if (!contact && current.sides.some(s => s.losses > 0)) {
      moments.push({ step: current.step, title: 'First contact' });
      contact = true;
    } else if (!retreat && current.regiments.some(r => r.state === 'routing')) {
      moments.push({ step: current.step, title: 'First retreat' });
      retreat = true;
    }
  });
  try {
    renderer.mount(host);
    renderer.watchBattle(battle.id);
    run();
    if (!renderer.battleTimeline()) throw new Error('The battle could not be recorded.');
    renderer.seekBattle(0);
    renderer.focus(battle.x, battle.y, true);
  } catch (error) {
    renderer.dispose();
    throw error;
  }
  let disposed = false;
  return {
    renderer,
    id: battle.id,
    moments,
    rate: 0,
    dispose() {
      if (disposed) return;
      disposed = true;
      closed();
      renderer.dispose();
    },
  };
}

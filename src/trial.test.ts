import { describe, expect, it } from 'vitest';
import type { RendererApi } from './core/api';
import { BATTLE_STEPS_PER_DAY, WATCH_TPS } from './core/constants';
import { createGame, newGame } from './core/game';
import { serializeWorld } from './core/save';
import { BATTLEFIELDS, type TrialSettings } from './core/trial';
import type { Battle } from './core/types';
import { createEmptyWorld } from './core/world';
import { prepareBattleTrial } from './military/trial';
import { SIM_MODULES } from './modules';
import { BattlePlayback } from './render/playback';
import { paintBattlefield } from './worldgen/battlefield';

function run(settings: TrialSettings) {
  const world = createEmptyWorld(settings.seed, 72, 72);
  paintBattlefield(world, settings.terrain);
  const { ctx } = createGame(world, SIM_MODULES);
  const { battle, run } = prepareBattleTrial(ctx, settings);
  const playback = new BattlePlayback(world);
  playback.watch(battle.id);
  // Headless run, with the renderer subscription enabled.
  ctx.renderer = {} as RendererApi;
  ctx.events.on('battleStep', b => playback.record(b));
  run();
  return { world, battle, playback };
}

describe('battle sandbox', () => {
  it('covers deployment through outcome on each field, even with large forces', () => {
    const fields = Object.keys(BATTLEFIELDS) as TrialSettings['terrain'][];
    for (const [index, terrain] of fields.entries()) {
      const era = index * 2 + 2;
      const { world, battle, playback } = run({ seed: 42, terrain, armies: [{ size: 5000, era }, { size: 4700, era }] });
      expect(battle.winner, terrain).not.toBeNull();
      expect(battle.sides.map(s => s.startMen)).toEqual([5000, 4700]);
      expect(battle.regiments.every(r => (r.age ?? 0) === Math.max(0, era - 5))).toBe(true);
      expect(playback.timeline()?.last).toBe(battle.step);
      playback.seek(0);
      expect(playback.watching?.step).toBe(0);
      expect(playback.watching?.winner).toBeNull();
      for (let i = 0; i < battle.step; i++) {
        playback.seek(i);
        for (const r of playback.watching!.regiments) {
          if (r.state === 'gone') continue;
          const tile = Math.round(r.y) * world.width + Math.round(r.x);
          if (!(world.biome[tile] > 2)) throw new Error(terrain + ' step ' + i + ' crossed water');
        }
      }
      playback.seek(battle.step);
      playback.advance(0, 0);
      expect(playback.fields).toHaveLength(1);
      expect(playback.fields[0]).toBe(battle);
      playback.watch(null);
      playback.advance(0, 0);
      expect(playback.fields).toHaveLength(0);
    }
  });

  it('presents the same Twin Lakes fight live and in replay through its last step', () => {
    const settings: TrialSettings = { seed: 42, terrain: 'lake', armies: [{ size: 3500, era: 4 }, { size: 2800, era: 4 }] };
    const replay = run(settings);
    replay.playback.seek(0);
    const world = createEmptyWorld(settings.seed, 72, 72);
    paintBattlefield(world, settings.terrain);
    const { ctx } = createGame(world, SIM_MODULES);
    const trial = prepareBattleTrial(ctx, settings);
    const live = new BattlePlayback(world);
    live.visible([{ battle: trial.battle }], true);
    ctx.renderer = {} as RendererApi;
    const dt = 0.5 / (BATTLE_STEPS_PER_DAY * WATCH_TPS);
    const frames: Battle[] = [];
    let enteredReview = false;
    ctx.events.on('battleStep', b => {
      live.record(b);
      if (b.step % BATTLE_STEPS_PER_DAY && b.endTick === null) return;
      while (frames.length < b.step * 2) {
        live.advance(dt, WATCH_TPS);
        frames.push(structuredClone(live.view(b.id)!));
        enteredReview ||= !!live.timeline();
      }
    });
    trial.run();
    // Keep assertions outside the event bus, which isolates listener errors.
    expect(enteredReview).toBe(false);
    expect(frames).toHaveLength(replay.battle.step * 2);
    for (const frame of frames) {
      replay.playback.advance(dt, WATCH_TPS);
      expect(frame).toEqual(replay.playback.watching);
    }
    expect(live.fields).toHaveLength(0);
    expect(trial.battle).toEqual(replay.battle);
  });

  it('can repeat a mismatch and resume the same campaign without consuming its RNG or changing its history', () => {
    const options = { width: 128, height: 96, seed: 7, tribes: 7, startEra: 4 };
    const campaign = newGame(options, SIM_MODULES);
    const reference = newGame(options, SIM_MODULES);
    const match: TrialSettings = { seed: 0, terrain: 'coast', armies: [{ size: 900, era: 3 }, { size: 180, era: 6 }] };
    for (let i = 0; i < 360; i++) { campaign.step(); reference.step(); }
    const initial = serializeWorld(campaign.world);
    const first = run(match);
    expect(run(match).battle).toEqual(first.battle);
    expect(serializeWorld(campaign.world) === initial).toBe(true);
    for (let i = 0; i < 360; i++) { campaign.step(); reference.step(); }
    expect(serializeWorld(campaign.world) === serializeWorld(reference.world)).toBe(true);
  });
});

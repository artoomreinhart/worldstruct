import { describe, expect, it } from 'vitest';
import { Biome } from '../../core/constants';
import type { Battle, Regiment } from '../../core/types';
import { createEmptyWorld } from '../../core/world';
import { simulate } from './preview';
import { contactOf, rectGap } from './resolve';
import { bankWaypoint, dryPath } from './route';
import { isFlier, moveTo } from './steer';
import { newBattleExtForTest } from './testutil';

function ground() {
  const w = createEmptyWorld(1, 32, 32);
  w.biome.fill(Biome.Grassland);
  const lake = (x: number, y: number) => { w.biome[y * w.width + x] = Biome.Lake; };
  const b = { x: 16, y: 16, radius: 7, step: 1 } as Battle;
  return { w, lake, b };
}

describe('formation movement', () => {
  it('finds the mouth of a cove even when the shortest way out starts in the opposite direction', () => {
    const { w, lake, b } = ground();
    for (let y = 14; y <= 18; y++) lake(17, y);
    for (let x = 14; x <= 16; x++) { lake(x, 14); lake(x, 18); }
    const via = bankWaypoint(w, b, 16, 16, 20, 16);
    expect(via?.x).toBeLessThan(16);
    const r = { id: 0, x: 16, y: 16, side: 0, state: 'advancing', kind: 'infantry', facing: 0, fatigue: 0 } as Regiment;
    const ctx: Parameters<typeof moveTo>[0] = { w, b, be: newBattleExtForTest(), bySide: [[r], []], ranged: false };
    for (; b.step < 100; b.step++) {
      const { x, y } = r;
      moveTo(ctx, r, 20, 16, 1);
      expect(dryPath(w, x, y, r.x, r.y)).toBe(true);
      if (Math.hypot(r.x - 20, r.y - 16) < 0.1) break;
    }
    expect(b.step).toBeLessThan(100);
  });

  it('does not cross touching water corners or search beyond the field', () => {
    const { w, lake, b } = ground();
    lake(17, 16);
    lake(16, 17);
    expect(dryPath(w, 16, 16, 17, 17)).toBe(false);
    expect(dryPath(w, 16, 16, 17.1, 16.9)).toBe(false);
    for (let y = 0; y < w.height_; y++) lake(17, y);
    expect(bankWaypoint(w, b, 16, 16, 20, 16)).toBeNull();
    expect(bankWaypoint(w, b, 16, 16, 2, 16)).toBeNull();
    expect(dryPath(w, 0, 0, -2, 0)).toBe(false);
  });

  it('keeps established contact through a small recoil but breaks it after separation', () => {
    const a = { id: 4, kind: 'infantry', men: 100, x: 0, y: 0, frontage: 1, facing: 0, state: 'melee', targetId: 5 } as Regiment;
    const b = { ...a, id: 5, x: 0.8, targetId: 4, facing: Math.PI };
    expect(contactOf(a, b)).not.toBeNull();
    b.x = 1.5;
    expect(contactOf(a, b)).toBeNull();
  });

  it('attributes exchanges to the actual regiments in a crowded fight', () => {
    const volleys = new Set();
    simulate({ seed: 3, preset: 'big', terrain: 'flat', observer: b => {
      for (const v of b.volleys) {
        if (volleys.has(v)) continue;
        volleys.add(v);
        const from = b.regiments.find(r => r.id === v.fromId);
        const to = b.regiments.find(r => r.id === v.toId);
        expect(from).toBeDefined();
        expect(to).toBeDefined();
        expect(from!.side).not.toBe(to!.side);
      }
    } });
    expect(volleys.size).toBeGreaterThan(10);
  });

  it('keeps pursuit groups apart in crowded battles without blocking aircraft overhead', () => {
    for (const [preset, age] of [['horde', undefined], ['big', 4], ['assault', undefined]] as const) {
      let samples = 0, crowded = 0, flyovers = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const result = simulate({ seed, preset, terrain: 'flat', attAge: age, defAge: age, observer: b => {
          if (b.phase === 'deploy' || b.phase === 'over') return;
          const active = b.regiments.filter(r => r.men && r.state !== 'gone' && r.state !== 'routing');
          for (const r of active) {
            samples++;
            let overlap = false;
            for (const other of active) {
              if (other === r || rectGap(r, other) >= -0.105) continue;
              if (isFlier(r) === isFlier(other)) overlap = true;
              else flyovers++;
            }
            if (overlap) crowded++;
          }
        } });
        expect(result.phase).toBe('over');
      }
      expect(samples).toBeGreaterThan(500);
      expect(crowded / samples, preset).toBeLessThan(0.04);
      if (age === 4) expect(flyovers).toBeGreaterThan(0);
    }
  });

  it('keeps both sides legible across a sustained fight and a shoreline', () => {
    let samples = 0, friendly = 0, hostile = 0, invalid = 0, withdrawals = 0;
    for (const terrain of ['flat', 'lake']) for (const seed of [1, 2, 3, 4]) {
      const end = simulate({ seed, preset: 'even', terrain, observer: b => {
        if (b.phase === 'deploy' || b.phase === 'over') return;
        const live = b.regiments.filter(r => r.men > 0 && r.state !== 'gone' && r.state !== 'routing');
        if (b.phase === 'rout' && b.regiments.some(r => r.state === 'routing')) withdrawals++;
        for (const r of live) {
          samples++;
          if (!(Math.hypot(r.x - b.x, r.y - b.y) <= b.radius)) invalid++;
          if (terrain === 'lake' && Math.hypot(Math.round(r.x) - 24, Math.round(r.y) - 22) < 3) invalid++;
          let ally = false, foe = false;
          for (const o of live) if (o !== r && rectGap(o, r) < -0.105) {
            if (o.side === r.side) ally = true;
            else foe = true;
          }
          if (ally) friendly++;
          if (foe) hostile++;
        }
      } });
      expect(end.phase).toBe('over');
      expect(end.winner).not.toBeNull();
    }
    expect(samples).toBeGreaterThan(1000);
    expect(invalid).toBe(0);
    expect(withdrawals).toBeGreaterThan(0);
    expect(friendly / samples).toBeLessThan(0.03);
    expect(hostile / samples).toBeLessThan(0.015);
  });
});

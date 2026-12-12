import { describe, expect, it } from 'vitest';
import { DAYS_PER_MONTH } from './constants';
import { createGame } from './game';
import type { Settlement } from './types';
import { createEmptyWorld } from './world';

describe('monthly settlement schedule', () => {
  it('preserves insertion order, including a same-day founding and destruction during a pass', () => {
    const world = createEmptyWorld(1, 64, 64);
    const { ctx } = createGame(world, []);
    const add = (id: number) => {
      world.settlements.set(id, { id } as Settlement);
      ctx.events.emit('settlementFounded', { settlementId: id });
    };
    for (const id of [59, 1, 29, 89, 3, 31]) add(id);
    world.tick = 1;
    const seen: number[] = [];
    for (const { id } of ctx.settlementsDue()) {
      seen.push(id);
      if (id === 59) {
        world.settlements.delete(29);
        ctx.events.emit('settlementDestroyed', { settlementId: 29, realmId: 5, cause: 'test', x: 0, y: 0 });
        add(119);
      }
    }
    expect(seen).toEqual([59, 89, 119]);
    ctx.events.emit('worldReady', {});
    for (world.tick = 1; world.tick <= DAYS_PER_MONTH; world.tick++) {
      const expected = [...world.settlements.values()].filter(s => (s.id + world.tick) % DAYS_PER_MONTH === 0);
      expect([...ctx.settlementsDue()]).toEqual(expected);
    }
  });
});

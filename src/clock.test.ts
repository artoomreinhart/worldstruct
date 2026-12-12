import { describe, expect, it } from 'vitest';
import { FrameClock } from './clock';
import { MAX_ERA } from './core/constants';
import { launchOptions } from './launch';

describe('browser frame clock', () => {
  it('stops an unrestricted batch immediately when the watched battle is over', () => {
    const clock = new FrameClock();
    let ticks = 0;
    clock.advance(0, Infinity, () => ticks++);
    clock.advance(16, Infinity, () => ticks++, () => ticks === 2);
    expect(ticks).toBe(2);
    clock.advance(32, 0, () => ticks++);
    expect(ticks).toBe(2);
  });

  it('measures slow frames in wall time and limits animation steps separately', () => {
    let steps = 0;
    const clock = new FrameClock(), step = () => { steps++; };
    clock.advance(0, 12, step);
    for (let n = 1; n <= 4; n++) expect(clock.advance(n * 250, 12, step)).toBe(0.1);
    expect([clock.fps, clock.tps, steps]).toEqual([4, 12, 12]);
  });

  it('does not fast forward on restore or step once after switching to pause', () => {
    let steps = 0;
    const clock = new FrameClock(), step = () => { steps++; };
    clock.advance(0, 3, step);
    clock.advance(200, 3, step);
    clock.reset();
    expect(clock.advance(500000, 3, step)).toBe(0);
    clock.advance(500200, 3, step);
    clock.advance(500300, 0, step);
    expect(steps).toBe(0);
    clock.advance(501300, 12, step);
    expect(steps).toBe(4); // a long stall cannot queue an entire second of simulation
    clock.advance(501400, 0, step);
    expect(steps).toBe(4);
  });
});

describe('launch options', () => {
  const parse = (query: string) => launchOptions(new URLSearchParams(query), () => 42);

  it('keeps zero seed, zero peoples and sandbox on generated and ready-made maps', () => {
    const opts = parse('seed=0&tribes=0&sandbox');
    for (const m of [opts.generated, opts.map]) expect(m).toMatchObject({ seed: 0, tribes: 0, sandbox: true });
  });

  it('preserves preset defaults and clamps malformed or out of range parameters', () => {
    const opts = parse('seed=&size=small');
    expect(opts.generated).toMatchObject({ seed: 42, tribes: 12, width: 192, height: 128 });
    expect(opts.map.tribes).toBeUndefined();
    expect(opts.place.startEra).toBe(8);
    const custom = parse('size=constructor&w=-20&h=9999&seed=NaN&tribes=1e6&era=20&sandbox=0');
    expect(custom.generated).toMatchObject({ width: 64, height: 1024, seed: 42, tribes: 200, startEra: MAX_ERA, sandbox: false });
  });
});

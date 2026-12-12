import { DAYS_PER_YEAR } from '../core/constants';

function fade(start: number, end: number, time: number): number {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** A byte for the vertex / instance buffers. The tropics stay green. */
export function seasonStrength(temperature: number): number {
  return Math.max(0, Math.min(255, (205 - temperature) * 3));
}

/** The calendar changes the two shader weights, never the live map or chunk cache.
 * At fast forward the seasons would flicker. Fade them out before then. */
export function seasonWeights(out: { x: number; y: number }, tick: number, daysPerSecond: number): void {
  const strength = 1 - fade(45, 150, daysPerSecond);
  const day = (tick % DAYS_PER_YEAR) / DAYS_PER_YEAR;
  out.x = strength * fade(0.395, 0.575, day) * (1 - fade(0.64, 0.79, day));
  out.y = strength * fade(0.68, 0.815, day) * (1 - fade(0.915, 1, day));
}

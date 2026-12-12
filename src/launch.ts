import { MAX_ERA } from './core/constants';
import { clampWorldDim, suggestTribes, WORLD_SIZES, type NewGameOpts } from './core/game';

/** Distinguish a deliberate zero from a missing or invalid URL option. */
function integer(params: URLSearchParams, name: string): number | undefined {
  const value = params.get(name)?.trim();
  if (!value) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

export function launchOptions(params: URLSearchParams, randomSeed: () => number) {
  const size = params.get('size');
  const preset = size === 'small' || size === 'large' ? WORLD_SIZES[size] : WORLD_SIZES.medium;
  const width = clampWorldDim(integer(params, 'w') ?? preset.width);
  const height = clampWorldDim(integer(params, 'h') ?? preset.height);
  const count = integer(params, 'tribes');
  const seed = integer(params, 'seed') ?? randomSeed();
  const tribes = count === undefined ? undefined : Math.max(0, Math.min(200, count));
  const era = integer(params, 'era');
  const startEra = Math.max(0, Math.min(MAX_ERA, era ?? 0));
  const sandbox = params.has('sandbox') && !['0', 'false'].includes(params.get('sandbox')!);
  const map = { seed, tribes, startEra, sandbox };
  const custom = params.has('w') || params.has('h');
  const generated: NewGameOpts = {
    ...map, name: 'Terra Nova', width, height,
    tribes: tribes ?? (custom ? suggestTribes(width, height) : preset.tribes),
  };
  return { generated, map, place: { tribes: tribes ?? 0, startEra: era === undefined ? 8 : startEra, sandbox } };
}

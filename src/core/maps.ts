// Built-in maps shipped with the game (files under public/maps, baked by scripts/bake-earth.py).

export interface BuiltinMap {
  id: string;
  name: string;
  /** Path of the .wsmap file relative to the site root. */
  file: string;
  width: number;
  height: number;
  /** Suggested number of starting peoples. */
  tribes: number;
  blurb: string;
}

export const BUILTIN_MAPS: readonly BuiltinMap[] = [
  {
    id: 'earth',
    name: 'Earth',
    file: 'maps/earth-1024.wsmap',
    width: 1024,
    height: 576,
    tribes: 64,
    blurb: 'The whole planet from real elevation, climate, river and coastline data. One tile is about 30 km.',
  },
  {
    id: 'earth-small',
    name: 'Earth (small)',
    file: 'maps/earth-512.wsmap',
    width: 512,
    height: 288,
    tribes: 32,
    blurb: 'The same planet at half the detail: quicker to load and lighter to simulate.',
  },
];

export const builtinMap = (id: string): BuiltinMap | undefined => BUILTIN_MAPS.find((m) => m.id === id);

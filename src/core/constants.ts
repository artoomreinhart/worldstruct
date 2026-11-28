// Shared constants. Tile layers store these numeric codes in typed arrays.

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR; // 360

/** Terrain height levels are integers 0..MAX_HEIGHT. Levels below SEA_LEVEL are sea floor. */
export const MAX_HEIGHT = 31;
export const SEA_LEVEL = 8;
/** Heights >= this are mountainous (slow, poor land); >= SNOW_LEVEL are snow-capped. */
export const MOUNTAIN_LEVEL = 20;
export const SNOW_LEVEL = 25;

/** Renderer/world chunk edge in tiles. world.dirtyChunks holds chunk indices (cy * chunksX + cx). */
export const CHUNK = 16;

/** Render-space units: one tile is 1x1 on XZ, each height level is HEIGHT_STEP on Y. */
export const TILE_SIZE = 1;
export const HEIGHT_STEP = 0.3;

export const Biome = {
  Ocean: 0,
  Coast: 1, // shallow sea
  Lake: 2,
  Beach: 3,
  Grassland: 4,
  Forest: 5,
  Rainforest: 6,
  Savanna: 7,
  Desert: 8,
  Steppe: 9,
  Taiga: 10,
  Tundra: 11,
  Ice: 12,
  Mountain: 13,
  Swamp: 14,
  Wasteland: 15, // volcanic / scorched / cursed ground
} as const;
export type BiomeId = (typeof Biome)[keyof typeof Biome];
export const BIOME_NAMES = [
  'Ocean', 'Coast', 'Lake', 'Beach', 'Grassland', 'Forest', 'Rainforest', 'Savanna',
  'Desert', 'Steppe', 'Taiga', 'Tundra', 'Ice', 'Mountain', 'Swamp', 'Wasteland',
] as const;

export const Resource = {
  None: 0,
  Fish: 1,
  Game: 2,
  Grain: 3,
  Horses: 4,
  Stone: 5,
  Iron: 6,
  Copper: 7,
  Gold: 8,
  Gems: 9,
  Salt: 10,
  Spices: 11,
  Furs: 12,
  Incense: 13,
  Marble: 14,
  Wine: 15,
} as const;
export type ResourceId = (typeof Resource)[keyof typeof Resource];
export const RESOURCE_NAMES = [
  'None', 'Fish', 'Game', 'Grain', 'Horses', 'Stone', 'Iron', 'Copper', 'Gold', 'Gems',
  'Salt', 'Spices', 'Furs', 'Incense', 'Marble', 'Wine',
] as const;

/** One structure per tile (world.structure). world.structureVariant holds its level 0..3. */
export const Structure = {
  None: 0,
  House: 1, // level 0 hut, 1 house, 2 townhouse, 3 manor
  Farm: 2,
  Pasture: 3,
  LumberCamp: 4,
  Mine: 5,
  Dock: 6,
  Market: 7,
  Workshop: 8,
  Granary: 9,
  Shrine: 10,
  Temple: 11, // level grows with faith's organization
  Palace: 12, // seat of the settlement's lord; level = settlement tier
  Fort: 13,
  Barracks: 14,
  Library: 15,
  Monument: 16,
  Tomb: 17,
  Tower: 18,
  HolySite: 19,
  Ruin: 20,
} as const;
export type StructureId = (typeof Structure)[keyof typeof Structure];
export const STRUCTURE_NAMES = [
  'None', 'House', 'Farm', 'Pasture', 'Lumber Camp', 'Mine', 'Dock', 'Market', 'Workshop',
  'Granary', 'Shrine', 'Temple', 'Palace', 'Fort', 'Barracks', 'Library', 'Monument', 'Tomb',
  'Tower', 'Holy Site', 'Ruin',
] as const;

/** Settlement tiers by population. */
export const TIER_NAMES = ['Camp', 'Village', 'Town', 'City', 'Metropolis'] as const;
export const TIER_POP = [0, 150, 800, 3000, 10000] as const;

/** Realm ranks. */
export const RANK_NAMES = ['Tribe', 'Chiefdom', 'Principality', 'Kingdom', 'Empire'] as const;

/** Tactical battles advance this many sub-steps per tick (day). */
export const BATTLE_STEPS_PER_DAY = 6;
/** Ticks per second while the player is watching a battle in slow motion. */
export const WATCH_TPS = 0.75;

/** Simulation speeds in ticks (days) per real second; index 0 = paused. */
export const SPEEDS = [0, 3, 12, 45, 150] as const;

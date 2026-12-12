// Shared constants. Tile layers store these numeric codes in typed arrays.

export const DAYS_PER_MONTH = 30;
export const MONTHS_PER_YEAR = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS_PER_YEAR; // 360

/** Terrain height levels are integers 0..MAX_HEIGHT. Levels below SEA_LEVEL are sea floor. */
export const MAX_HEIGHT = 112;
export const SEA_LEVEL = 24;
/** Heights >= this are mountainous (slow, poor land); >= SNOW_LEVEL are snow-capped. */
export const MOUNTAIN_LEVEL = 46;
export const SNOW_LEVEL = 72;

/** Renderer/world chunk edge in tiles. world.dirtyChunks holds chunk indices (cy * chunksX + cx). */
export const CHUNK = 16;

/** Render-space units: one tile is 1x1 on XZ, each height level is HEIGHT_STEP on Y. */
export const TILE_SIZE = 1;
export const HEIGHT_STEP = 0.2;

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

// ---- technological eras ----
/** Culture.era is an index into this list. */
export const ERA_NAMES = [
  'Stone Age', 'Bronze Age', 'Iron Age', 'Classical Age', 'Medieval Age', 'Renaissance',
  'Industrial Age', 'Modern Age', 'Information Age', 'Fusion Age', 'Stellar Age',
] as const;
export const MAX_ERA = ERA_NAMES.length - 1;
/**
 * Looks and warfare change by "tech age": 0 covers every pre-industrial era (0..5), then each later era
 * is its own age. Renderer models, unit names and battle weapons are keyed by tech age.
 */
export const TECH_AGE_NAMES = ['Classic', 'Industrial', 'Modern', 'Information', 'Fusion', 'Stellar'] as const;
export const MAX_TECH_AGE = TECH_AGE_NAMES.length - 1;
export const techAgeOfEra = (era: number): number => Math.max(0, Math.min(MAX_TECH_AGE, Math.floor(era || 0) - 5));

/**
 * What each of the seven regiment roles fields in each tech age (index = tech age). The role keeps its
 * RegimentKind id throughout: `spearmen` stay the anti-mounted line, `archers` the long-range support,
 * `skirmishers` the loose-order harassers, `cavalry` the shock arm, `horse_archers` the fast shooters.
 */
export const UNIT_NAMES = {
  infantry: ['Infantry', 'Line Infantry', 'Riflemen', 'Mechanized Infantry', 'Exo Troopers', 'Void Legionnaires'],
  spearmen: ['Spearmen', 'Grenadiers', 'Machine Gunners', 'Anti-Armour Teams', 'Rail Gunners', 'Plasma Lancers'],
  archers: ['Archers', 'Field Artillery', 'Howitzers', 'Rocket Batteries', 'Plasma Artillery', 'Singularity Batteries'],
  skirmishers: ['Skirmishers', 'Sharpshooters', 'Snipers', 'Drone Operators', 'Combat Drones', 'Nanite Swarms'],
  cavalry: ['Cavalry', 'Dragoons', 'Tanks', 'Battle Tanks', 'Hover Tanks', 'Titan Walkers'],
  horse_archers: ['Horse Archers', 'Armoured Cars', 'Gunships', 'Attack Helicopters', 'Grav Skimmers', 'Starfighters'],
  guard: ['Guard', 'Imperial Guard', 'Special Forces', 'Cyber Commandos', 'Mech Walkers', 'Ascended Guard'],
} as const;

/** What a missile volley is made of; the renderer draws each differently. */
export const PROJECTILE_KINDS = ['arrow', 'bullet', 'shell', 'rocket', 'laser', 'plasma'] as const;
export type ProjectileKind = (typeof PROJECTILE_KINDS)[number];

/** Tactical battles advance this many sub-steps per tick (day). */
export const BATTLE_STEPS_PER_DAY = 6;
/** Step zero is deployment. The first six completed steps belong to day one. */
export const battleDay = (step: number): number => Math.max(1, Math.ceil(step / BATTLE_STEPS_PER_DAY));
/** Ticks per second while the player is watching a battle in slow motion. */
export const WATCH_TPS = 0.75;

/**
 * Campaign days per second, indexed by keyboard shortcut. Keep the usual
 * 1–7 shortcuts (7 is uncapped) and offer the sandbox rates on 8 and 9.
 */
export const SPEEDS = [0, 3, 12, 45, 150, 360, 1080, Infinity, WATCH_TPS, WATCH_TPS / 2] as const;

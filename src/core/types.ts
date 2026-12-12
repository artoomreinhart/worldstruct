// ============================================================================
// WORLDSTRUCT — shared data model. This file is the contract between modules.
// All persistent simulation state lives in `World` (plain data: numbers,
// strings, arrays, plain objects, Maps keyed by id, typed arrays) so it can be
// saved/loaded generically. Module-private persistent state goes in
// `world.ext[moduleName]` or an entity's `ext` bag — never in module globals.
// ============================================================================

import type { ProjectileKind } from './constants';

export type Id = number;

export interface TilePos {
  x: number;
  y: number;
}

export type EntityType =
  | 'settlement'
  | 'realm'
  | 'character'
  | 'dynasty'
  | 'culture'
  | 'religion'
  | 'army'
  | 'war'
  | 'unit'
  | 'battle';

export interface EntityRef {
  type: EntityType;
  id: Id;
}

/** Timed numeric modifier attached to a settlement, realm or character. */
export interface Modifier {
  id: string; // e.g. 'blessed', 'cursed', 'plague', 'golden_age'
  label: string; // human-readable
  untilTick: number; // expires when world.tick >= untilTick (Infinity = permanent)
  /** key -> additive delta. Keys are free-form but shared ones are listed in MOD_KEYS (api.ts). */
  effects: Record<string, number>;
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

export interface World {
  saveVersion: number;
  seed: number;
  name: string;
  width: number;
  height_: number; // map height in tiles (named height_ to avoid clashing with the `height` layer)
  /** Days elapsed. Day 0 = 1st of month 1, year 1. Use core/time helpers. */
  tick: number;
  nextId: Id;
  rngState: [number, number, number, number];

  // ---- tile layers, length = width * height_, index = y * width + x ----
  height: Uint8Array; // 0..MAX_HEIGHT, see SEA_LEVEL
  biome: Uint8Array; // Biome
  flora: Uint8Array; // tree cover 0 none .. 3 dense
  resource: Uint8Array; // Resource
  fertility: Uint8Array; // 0..255 farmland quality
  temperature: Uint8Array; // 0 (polar) .. 255 (scorching)
  moisture: Uint8Array; // 0 (arid) .. 255 (soaked)
  river: Uint8Array; // 0 none, 1 stream, 2 river, 3 great river
  road: Uint8Array; // 0 none, 1 path, 2 paved road
  structure: Uint8Array; // Structure
  structureVariant: Uint8Array; // structure level 0..3
  owner: Int32Array; // settlement id owning the tile, -1 = unclaimed
  fire: Uint8Array; // 0 not burning, >0 remaining burn intensity

  /** Chunks whose tiles changed since the renderer last consumed them. Use core/grid markDirty(). */
  dirtyChunks: Set<number>;

  // ---- entity tables ----
  settlements: Map<Id, Settlement>;
  realms: Map<Id, Realm>;
  characters: Map<Id, Character>;
  dynasties: Map<Id, Dynasty>;
  cultures: Map<Id, Culture>;
  religions: Map<Id, Religion>;
  armies: Map<Id, Army>;
  units: Map<Id, Unit>;
  wars: Map<Id, War>;
  /** Tactical battles in progress (and for a few days after they end, for the result display). */
  battles: Map<Id, Battle>;

  chronicle: ChronicleEntry[];
  divine: DivineState;

  /** Module-private persistent state keyed by module name (must be save-friendly plain data). */
  ext: Record<string, any>;

  /** Set when the map is a piece of the real Earth; absent on invented worlds. See core/terrain.ts. */
  geo?: GeoRef;
}

/**
 * How a real-Earth map lies on the globe. `miller`: the whole planet in Miller cylindrical projection,
 * `lon0` at the centre column, from `latN` at the top row to `latS` at the bottom. `local`: a real place
 * around (lat, lon) at a fixed ground distance per tile, north up.
 */
export type GeoRef =
  | { kind: 'miller'; lon0: number; latN: number; latS: number; attribution?: string }
  | { kind: 'local'; lat: number; lon: number; metersPerTile: number; label?: string; attribution?: string };

export interface DivineState {
  /** Current divine power (the god-player's mana), spent by powers. */
  power: number;
  maxPower: number;
  /** When true powers are free (creative mode). */
  sandbox: boolean;
  /** Counters for stats/achievements. */
  miracles: number;
  wraths: number;
}

// ---------------------------------------------------------------------------
// Settlements (owned by the society module)
// ---------------------------------------------------------------------------

export interface PlagueState {
  name: string;
  severity: number; // 0..1 monthly mortality scale
  untilTick: number;
}

export interface Settlement {
  id: Id;
  name: string;
  x: number;
  y: number;
  foundedTick: number;
  /** Every settlement belongs to exactly one realm (a lone tribe is a one-settlement realm). */
  realmId: Id;
  pop: number;
  tier: number; // 0..4, see TIER_NAMES
  /** Population shares by culture id / religion id; each sums to 1. Use core/util share helpers. */
  cultures: Record<Id, number>;
  religions: Record<Id, number>;
  food: number; // stored food
  wealth: number; // accumulated local wealth
  /** Monthly outputs written by society; politics collects taxIncome, military draws manpower. */
  taxIncome: number;
  manpower: number; // men currently available to levy
  manpowerMax: number;
  prosperity: number; // 0..100
  unrest: number; // 0..100; politics turns high unrest into revolts
  devastation: number; // 0..100 from war/disaster, decays
  development: number; // 0..100 long-term infrastructure level
  fortLevel: number; // 0..4
  garrison: number;
  /** Tile indices owned (world.owner[i] === id). Maintained by society. */
  tiles: number[];
  /** Count of structures by Structure id (index = Structure code). */
  buildings: number[];
  /** Realm currently occupying it in a war (military sets/clears), else null. */
  occupiedBy: Id | null;
  /** Army id besieging, else null. */
  siegedBy: Id | null;
  plague: PlagueState | null;
  /** Settlement ids with an active trade link. */
  tradeLinks: Id[];
  isHolySiteOf: Id[]; // religion ids
  mods: Modifier[];
  ext: Record<string, any>;
}

// ---------------------------------------------------------------------------
// Realms (owned by the politics module)
// ---------------------------------------------------------------------------

export type Government =
  | 'tribal'
  | 'chiefdom'
  | 'nomadic'
  | 'feudal'
  | 'despotic'
  | 'republic'
  | 'merchant_republic'
  | 'theocracy';

export type SuccessionLaw =
  | 'strongest' // tribal: most capable claimant seizes rule
  | 'primogeniture'
  | 'ultimogeniture'
  | 'seniority' // oldest dynast
  | 'partition' // realm split among children
  | 'elective' // vassals / elders elect
  | 'tanistry' // elective within the dynasty
  | 'theocratic' // faith appoints
  | 'open'; // republics: non-hereditary

export type GenderLaw = 'male_only' | 'male_preference' | 'equal' | 'female_preference' | 'female_only';

export interface RealmRelation {
  /** Lasting diplomatic opinion modifier -100..100 (events add/subtract, drifts to 0). */
  opinion: number;
  alliance: boolean;
  truceUntil: number; // tick; 0 = none
  tradePact: boolean;
  /** This realm pays tribute to the other. */
  paysTributeTo: boolean;
  rivalry: boolean;
  /** Dynastic marriage tie strength (count of active marriages). */
  marriageTies: number;
  /** Tick of last war between the two, -1 = never. */
  lastWarTick: number;
}

export interface Faction {
  id: Id;
  kind: 'independence' | 'claimant' | 'liberty' | 'religious' | 'cultural' | 'populist';
  /** Member vassal realm ids and/or discontented settlement ids. */
  realmIds: Id[];
  settlementIds: Id[];
  claimantId: Id | null; // character backed by a claimant faction
  strength: number; // relative to the liege's strength, 0..n
  discontent: number; // 0..100; fires an ultimatum / civil war near 100
}

export interface Realm {
  id: Id;
  /** Short name, e.g. "Avaria". Use politics.fullName() for "Kingdom of Avaria". */
  name: string;
  color: number; // 0xRRGGBB, unique-ish map colour
  foundedTick: number;
  destroyedTick: number | null;
  rulerId: Id | null;
  capitalId: Id; // settlement id, -1 while landless
  settlementIds: Id[];
  /** Direct liege realm (vassalage), null if independent. Use core/util topLiege(). */
  liegeId: Id | null;
  vassalIds: Id[];
  rank: number; // 0..4, see RANK_NAMES
  government: Government;
  succession: SuccessionLaw;
  genderLaw: GenderLaw;
  /** Crown authority 0..4: higher = more tax/levy from vassals but angrier vassals. */
  centralization: number;
  /** 0 persecute other faiths .. 2 full tolerance. */
  tolerance: number;
  cultureId: Id;
  religionId: Id;
  treasury: number;
  income: number; // last month's net, for UI
  stability: number; // 0..100
  legitimacy: number; // 0..100 of current ruler
  prestige: number;
  /** Keyed by other realm id. Access through politics.relation() which creates on demand. */
  relations: Record<Id, RealmRelation>;
  /** Settlement ids this realm claims (casus belli). */
  claims: Id[];
  warIds: Id[];
  factions: Faction[];
  /** Council seat -> character id. Seats: 'marshal' | 'steward' | 'chancellor' | 'spymaster' | 'priest'. */
  council: Record<string, Id>;
  /** True for rebels / hordes / governments-in-exile that may exist without land. */
  landless: boolean;
  mods: Modifier[];
  ext: Record<string, any>;
}

// ---------------------------------------------------------------------------
// Characters & dynasties (owned by the characters module)
// ---------------------------------------------------------------------------

export type Sex = 'm' | 'f';

export type CharacterRole =
  | 'ruler'
  | 'consort'
  | 'heir'
  | 'courtier'
  | 'councillor'
  | 'commander'
  | 'priest'
  | 'prophet'
  | 'wanderer';

export type DeathCause =
  | 'old_age'
  | 'illness'
  | 'plague'
  | 'battle'
  | 'murder'
  | 'execution'
  | 'childbirth'
  | 'accident'
  | 'duel'
  | 'divine' // smitten by the player
  | 'disaster'
  | 'starvation'
  | 'unknown';

export interface Skills {
  diplomacy: number; // 0..20
  martial: number;
  stewardship: number;
  intrigue: number;
  learning: number;
  prowess: number;
}

/** Personality axes derived from traits, each -1..1. Drives all character/realm AI. */
export interface Personality {
  boldness: number; // craven .. brave
  ambition: number; // content .. ambitious
  greed: number; // generous .. greedy
  honor: number; // deceitful .. honest
  compassion: number; // cruel .. kind
  zeal: number; // cynical .. zealous
  rationality: number; // impulsive/wrathful .. calm/patient
  sociability: number; // shy .. gregarious
  vengefulness: number; // forgiving .. vengeful
}

export interface CharacterRelation {
  /** Persistent opinion modifier this character holds toward the other, -100..100. */
  opinion: number;
  kind: 'none' | 'friend' | 'rival' | 'lover' | 'nemesis';
}

export interface Scheme {
  kind: 'murder' | 'seduce' | 'befriend' | 'claim' | 'convert' | 'overthrow';
  targetId: Id; // character (or realm for claim/overthrow)
  progress: number; // 0..100
  secrecy: number; // 0..100
  startTick: number;
}

export interface BioEntry {
  tick: number;
  text: string;
}

export interface Character {
  id: Id;
  name: string;
  /** Regnal/epithet e.g. "the Bold"; empty if none. */
  epithet: string;
  sex: Sex;
  birthTick: number;
  deathTick: number | null;
  deathCause: DeathCause | null;
  dynastyId: Id | null;
  fatherId: Id | null;
  motherId: Id | null;
  spouseIds: Id[];
  childIds: Id[];
  cultureId: Id;
  religionId: Id;
  /** Trait ids from the characters module catalogue (characters.traitInfo). */
  traits: string[];
  skills: Skills;
  health: number; // 0..10, dies near 0
  fertility: number; // 0..1
  piety: number;
  prestige: number;
  stress: number; // 0..100
  /** Court/realm the character lives in, null for wanderers. */
  realmId: Id | null;
  /** Realm ruled by this character, null if none. A character rules at most one realm. */
  rulerOf: Id | null;
  role: CharacterRole;
  /** Army led, if any. */
  armyId: Id | null;
  /** Opinions/relationships toward other characters, keyed by character id. */
  relations: Record<Id, CharacterRelation>;
  /** Realm ids this character has a claim on. */
  claims: Id[];
  scheme: Scheme | null;
  mods: Modifier[];
  /** Notable life events, newest last (capped). */
  bio: BioEntry[];
  /** Seed for the procedural pixel portrait. */
  portraitSeed: number;
  /** Player-facing bookmark. */
  favorite: boolean;
  ext: Record<string, any>;
}

export interface Dynasty {
  id: Id;
  name: string;
  founderId: Id | null;
  cultureId: Id;
  foundedTick: number;
  renown: number;
  /** All members ever, living and dead. */
  memberIds: Id[];
  /** Procedural heraldry: UI derives a coat of arms from this. */
  heraldrySeed: number;
  motto: string;
}

// ---------------------------------------------------------------------------
// Cultures (owned by the culture module)
// ---------------------------------------------------------------------------

export type ArchStyle =
  | 'timber' // northern halls, thatch
  | 'stone' // grey masonry, slate
  | 'adobe' // desert mudbrick, flat roofs
  | 'marble' // classical columns, terracotta
  | 'pagoda' // curved tiered roofs
  | 'yurt' // steppe tents & hide
  | 'jungle' // stilt houses, stepped pyramids
  | 'nordic'; // steep roofs, dark wood, turf

export type Ethos =
  | 'warlike'
  | 'spiritual'
  | 'mercantile'
  | 'communal'
  | 'scholarly'
  | 'stoic'
  | 'courtly'
  | 'nomadic'
  | 'seafaring';

/** Cultural value axes, each -1..1. They drift over time and shape AI + compatibility. */
export interface CultureValues {
  militarism: number; // pacifist .. martial
  piety: number; // secular .. devout
  tradition: number; // innovative .. traditionalist
  collectivism: number; // individualist .. communal
  hierarchy: number; // egalitarian .. stratified
  xenophobia: number; // open .. insular
  mercantilism: number; // agrarian/self-sufficient .. trading
}

export interface Culture {
  id: Id;
  name: string;
  color: number; // 0xRRGGBB for the culture map mode
  parentId: Id | null;
  /** Root ancestor culture id (heritage group); equals own id for root cultures. */
  heritageId: Id;
  foundedTick: number;
  extinctTick: number | null;
  originX: number;
  originY: number;
  ethos: Ethos;
  values: CultureValues;
  /** Tradition ids from the culture module catalogue (culture.traditionInfo). */
  traditions: string[];
  /** Unlocked innovation ids (culture.innovationInfo). */
  innovations: string[];
  /** Technological era, an index into ERA_NAMES (0 Stone .. 5 Renaissance .. 10 Stellar). */
  era: number;
  archStyle: ArchStyle;
  genderLaw: GenderLaw;
  /** Appearance seeds for portraits: skin tone 0..1 (light..dark), hair hue index 0..5. */
  skinTone: number;
  hairTone: number;
  /** Cached living population, refreshed monthly by the culture module. */
  population: number;
  /** Language spec etc. — private to the culture module. */
  ext: Record<string, any>;
}

// ---------------------------------------------------------------------------
// Religions (owned by the religion module)
// ---------------------------------------------------------------------------

export type ReligionKind =
  | 'animism'
  | 'ancestor_worship'
  | 'polytheism'
  | 'henotheism'
  | 'monotheism'
  | 'dualism'
  | 'pantheism'
  | 'philosophy'
  | 'mystery_cult';

export interface Deity {
  name: string;
  /** e.g. 'sun', 'war', 'harvest', 'death', 'sea', 'wisdom', 'love', 'storm', 'moon', 'trickery'. */
  domain: string;
  sex: Sex | 'n';
  epithet: string; // "the Unconquered Sun"
}

export interface Doctrines {
  clergy: 'none' | 'shamans' | 'priesthood' | 'monastic' | 'theocratic';
  headOfFaith: 'none' | 'spiritual' | 'temporal';
  /** 0 never proselytises .. 2 aggressively missionary. */
  proselytism: number;
  /** 0 fundamentalist .. 2 pluralist (attitude to other faiths). */
  pluralism: number;
  holyWar: boolean;
  marriage: 'monogamy' | 'polygamy' | 'concubinage';
  gender: 'male_clergy' | 'female_clergy' | 'any_clergy';
  afterlife: 'reincarnation' | 'paradise' | 'ancestors' | 'oblivion' | 'underworld';
  sacrifice: 'none' | 'offerings' | 'animal' | 'human';
}

export interface Religion {
  id: Id;
  name: string;
  /** Follower noun, e.g. "Solari". */
  adherent: string;
  color: number; // 0xRRGGBB for the religion map mode
  parentId: Id | null;
  foundedTick: number;
  extinctTick: number | null;
  founderId: Id | null; // character
  originX: number;
  originY: number;
  kind: ReligionKind;
  deities: Deity[];
  /** Tenet ids from the religion module catalogue (religion.tenetInfo). */
  tenets: string[];
  doctrines: Doctrines;
  /** Organized faiths have scripture/hierarchy; unorganized ones are folk traditions. */
  organized: boolean;
  /** Settlement ids. */
  holySites: Id[];
  /** Head of faith character id, if doctrine has one. */
  headId: Id | null;
  fervor: number; // 0..100
  /** How the faith regards the player-god: -100 demon .. 100 chief deity. Miracles/wrath move it. */
  divineFavor: number;
  /** Cached follower count, refreshed monthly by the religion module. */
  followers: number;
  /** Seed for the procedural holy symbol. */
  symbolSeed: number;
  ext: Record<string, any>;
}

// ---------------------------------------------------------------------------
// Movers: armies (military module) and generic units (society / religion / worldgen)
// ---------------------------------------------------------------------------

/** Anything that walks the map. Advance with core/grid advanceMover(). */
export interface Mover {
  /** Current tile. */
  x: number;
  y: number;
  /** Smooth position in tile units for rendering (tile centre = integer coords). */
  px: number;
  py: number;
  /** Tile indices to walk, as returned by findPath (start excluded, goal included). */
  path: number[];
  /** Index into `path` of the next tile to step onto; >= path.length means stationary. */
  pathIndex: number;
  /** Facing in radians (0 = +x), for the renderer. */
  facing: number;
}

export type ArmyState = 'idle' | 'marching' | 'sieging' | 'fighting' | 'retreating' | 'raiding';

export interface Army extends Mover {
  id: Id;
  realmId: Id;
  name: string;
  soldiers: number;
  morale: number; // 0..100
  /** Combat multiplier from tech/training/culture, ~0.5..2. */
  quality: number;
  leaderId: Id | null;
  state: ArmyState;
  warId: Id | null;
  /** Settlement being marched on / besieged. */
  targetSettlementId: Id | null;
  /** Siege progress 0..100 while sieging. */
  siegeProgress: number;
  /** Settlement the levy was mostly raised from (returns survivors on disband). */
  homeSettlementId: Id | null;
  isRebel: boolean;
  /** True while crossing water on transports. */
  embarked: boolean;
  ext: Record<string, any>;
}

export type UnitKind =
  | 'settler'
  | 'caravan'
  | 'missionary'
  | 'refugee'
  | 'pilgrim'
  | 'ship'
  | 'herd' // wild grazing animals
  | 'predator'
  | 'monster';

export interface Unit extends Mover {
  id: Id;
  kind: UnitKind;
  /** Module name that simulates this unit ('society' | 'religion' | 'nature' | ...). */
  ownerModule: string;
  realmId: Id | null;
  cultureId: Id | null;
  religionId: Id | null;
  /** People (or animals) represented. */
  count: number;
  fromSettlementId: Id | null;
  toSettlementId: Id | null;
  /** Destination tile index, -1 if wandering. */
  targetTile: number;
  /** Visual variant (e.g. animal species index). */
  variant: number;
  ext: Record<string, any>;
}

// ---------------------------------------------------------------------------
// Wars (owned by the military module)
// ---------------------------------------------------------------------------

export type CasusBelliKind =
  | 'conquest' // take target settlements
  | 'claim' // press a claim on settlements
  | 'holy_war'
  | 'subjugation' // make defender a vassal/tributary
  | 'independence' // vassal vs liege
  | 'civil_war' // faction vs liege (claimant / liberty)
  | 'revolt' // peasant / religious / cultural uprising
  | 'raid' // loot, no territory
  | 'revenge'
  | 'divine'; // incited by the player

export interface CasusBelli {
  kind: CasusBelliKind;
  /** Settlements demanded by the attacker on victory. */
  targetSettlementIds: Id[];
  /** Character to be installed on victory (claimant wars). */
  claimantId: Id | null;
}

export interface BattleRecord {
  tick: number;
  x: number;
  y: number;
  attackerRealmId: Id;
  defenderRealmId: Id;
  attackerLosses: number;
  defenderLosses: number;
  winner: 'attacker' | 'defender';
  name: string;
}

export type WarResult = 'attacker' | 'defender' | 'white_peace';

export interface War {
  id: Id;
  name: string;
  startTick: number;
  endTick: number | null;
  /** War leaders. */
  attackerId: Id;
  defenderId: Id;
  /** All belligerent realm ids per side, leaders included. */
  attackers: Id[];
  defenders: Id[];
  cb: CasusBelli;
  /** -100 (defender winning) .. 100 (attacker winning). */
  warScore: number;
  battles: BattleRecord[];
  attackerCasualties: number;
  defenderCasualties: number;
  result: WarResult | null;
}

// ---------------------------------------------------------------------------
// Tactical battles (owned by the military module, drawn by the renderer)
//
// When hostile armies meet they do not resolve abstractly: a Battle is created and each army deploys as
// REGIMENTS on the map around the battle centre. The battle is simulated in sub-steps
// (BATTLE_STEPS_PER_DAY per tick): lines advance, archers loose volleys, cavalry flanks and charges,
// infantry grinds in melee, regiments break and rout, the winner pursues. Regiment positions are in
// tile coordinates (floats) on the real terrain, so the renderer can draw every formation and the
// player can watch nations fight.
// ---------------------------------------------------------------------------

export type RegimentKind =
  | 'infantry' // sword/axe line infantry
  | 'spearmen' // cheap, strong vs cavalry
  | 'archers' // ranged foot
  | 'skirmishers' // javelins/slings: short range, fast, weak in melee
  | 'cavalry' // shock cavalry: charges, flanks, pursues
  | 'horse_archers' // mounted ranged (steppe peoples)
  | 'guard'; // elite household troops (the general rides with one of these)

export type RegimentState =
  | 'deploying' // forming up at its start position
  | 'advancing' // marching toward a position / the enemy line
  | 'holding' // standing its ground
  | 'shooting' // loosing volleys at targetId
  | 'charging' // closing fast to melee (charge bonus on impact)
  | 'melee' // locked in combat with targetId
  | 'routing' // broken, fleeing toward its side's rear
  | 'pursuing' // chasing routers
  | 'gone'; // destroyed or fled the field (kept for the after-battle report)

export interface Regiment {
  id: Id;
  armyId: Id;
  realmId: Id;
  side: 0 | 1;
  kind: RegimentKind;
  /** e.g. "2nd Avarian Spears", "Household Guard of King Aldric". */
  name: string;
  men: number;
  startMen: number;
  morale: number; // 0..100; routs when it breaks
  fatigue: number; // 0..100
  /** Centre of the formation in tile coordinates (float). */
  x: number;
  y: number;
  /** Direction the formation faces, radians (0 = +x). */
  facing: number;
  /** Width of the formation's front in tiles (renderer derives ranks/files from men and this). */
  frontage: number;
  state: RegimentState;
  /** Enemy regiment being shot at / charged / fought, else null. */
  targetId: Id | null;
  /** Tech age of the army's equipment (see techAgeOfEra); absent in older saves = 0. */
  age?: number;
  /** True for the regiment the side's general fights in. */
  hasGeneral: boolean;
  kills: number;
}

/** A flight of missiles, for the renderer to draw as arrow arcs. */
export interface Volley {
  /** Formation identities for playback. Absent in older saves. */
  fromId?: Id;
  toId?: Id;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** battle.step at which it was loosed. */
  step: number;
  /** Rough number of missiles (scales how many arcs are drawn). */
  count: number;
  /** Absent = 'arrow'. */
  proj?: ProjectileKind;
}

export interface BattleSide {
  /** Leading realm of this side (colour of the side in the UI). */
  realmId: Id;
  armyIds: Id[];
  /** Commanding character, if any. */
  leaderId: Id | null;
  startMen: number;
  losses: number;
}

export type BattlePhase = 'deploy' | 'skirmish' | 'clash' | 'rout' | 'over';

export interface Battle {
  id: Id;
  /** "Battle of Mirhold". */
  name: string;
  warId: Id | null;
  /** 'field' between armies; 'assault' when besiegers storm a settlement defended by its garrison. */
  kind: 'field' | 'assault';
  settlementId: Id | null;
  /** Battlefield centre tile and radius in tiles (regiments stay within it). */
  x: number;
  y: number;
  radius: number;
  startTick: number;
  endTick: number | null;
  /** Sub-steps simulated so far (BATTLE_STEPS_PER_DAY per tick). */
  step: number;
  phase: BattlePhase;
  /** sides[0] = attacker (the side that marched in), sides[1] = defender. */
  sides: [BattleSide, BattleSide];
  regiments: Regiment[];
  /** Recent volleys only (capped at 16, or 32 in the ranged ages), oldest first. */
  volleys: Volley[];
  winner: 0 | 1 | null;
}

// ---------------------------------------------------------------------------
// Chronicle (the history log) and transient events
// ---------------------------------------------------------------------------

export type ChronicleCategory =
  | 'war'
  | 'politics'
  | 'religion'
  | 'culture'
  | 'character'
  | 'settlement'
  | 'disaster'
  | 'divine'
  | 'discovery';

export interface ChronicleEntry {
  id: Id;
  tick: number;
  category: ChronicleCategory;
  /** 1 minor (log only), 2 notable, 3 world-shaking (UI toasts these). */
  importance: 1 | 2 | 3;
  text: string;
  x?: number;
  y?: number;
  refs?: EntityRef[];
}

export type EffectKind =
  | 'meteor'
  | 'lightning'
  | 'fire'
  | 'smoke'
  | 'explosion'
  | 'blessing'
  | 'curse'
  | 'plague'
  | 'rain'
  | 'earthquake'
  | 'eruption'
  | 'nuke'
  | 'flood'
  | 'tornado'
  | 'battle'
  | 'conversion'
  | 'founding'
  | 'levelup'
  | 'death'
  | 'terraform';

export interface EffectSpec {
  kind: EffectKind;
  x: number;
  y: number;
  radius?: number;
  /** Seconds of real time; effects layer picks a default per kind. */
  duration?: number;
  color?: number;
}

/** Typed transient event bus payloads (ctx.events). Not persisted. */
export interface GameEvents {
  /** Fired by core once a new world is generated or a save is loaded: rebuild caches here. */
  worldReady: {};
  settlementFounded: { settlementId: Id };
  settlementDestroyed: { settlementId: Id; realmId: Id; cause: string; x: number; y: number };
  /** Fired by politics.transferSettlement after ownership changed. */
  settlementTransferred: { settlementId: Id; fromRealmId: Id; toRealmId: Id; reason: string };
  settlementTierChanged: { settlementId: Id; from: number; to: number };
  realmCreated: { realmId: Id };
  realmDestroyed: { realmId: Id; reason: string; absorbedById: Id | null };
  rulerChanged: { realmId: Id; oldRulerId: Id | null; newRulerId: Id | null; reason: string };
  vassalageChanged: { realmId: Id; oldLiegeId: Id | null; newLiegeId: Id | null };
  characterBorn: { characterId: Id };
  characterDied: { characterId: Id; cause: DeathCause; killerId: Id | null };
  characterMarried: { aId: Id; bId: Id };
  warDeclared: { warId: Id };
  warEnded: { warId: Id; result: WarResult };
  /** A tactical battle begins (armies are deploying). UI offers to watch it. */
  /** Synchronous view of a completed sub-step. Observers must copy anything they retain. */
  battleStep: Battle;
  battleStarted: { battleId: Id; x: number; y: number };
  /** A tactical battle is decided; world.battles keeps it a few more days for the result display. */
  battleEnded: { battleId: Id; winnerRealmId: Id; loserRealmId: Id };
  /** Emitted once per finished battle, after battleEnded (kept for older listeners). */
  battleFought: { warId: Id | null; x: number; y: number; winnerRealmId: Id; loserRealmId: Id };
  cultureCreated: { cultureId: Id; parentId: Id | null };
  religionCreated: { religionId: Id; parentId: Id | null };
  /** A settlement's majority culture / religion flipped. */
  settlementCultureChanged: { settlementId: Id; fromId: Id; toId: Id };
  /** A culture reached a new technological era (looks and weapons may change). */
  cultureEraAdvanced: { cultureId: Id; era: number };
  settlementReligionChanged: { settlementId: Id; fromId: Id; toId: Id };
  disaster: { kind: string; x: number; y: number; radius: number };
  /** Ask the renderer to play a visual effect. */
  effect: EffectSpec;
  /** A chronicle entry was added. */
  chronicle: ChronicleEntry;
  powerUsed: { powerId: string; x: number; y: number };
}

// ============================================================================
// Cross-module API contract. Each module implements its interface and assigns
// it to ctx.api.<name> inside its install(ctx). Modules call each other ONLY
// through ctx.api and ctx.events — never by importing another module's files.
// ============================================================================

import type { Rng } from './rng';
import type { EventBus } from './events';
import type { TerrainData } from './terrain';
import type {
  Army,
  Battle,
  CasusBelli,
  Character,
  CharacterRole,
  ChronicleEntry,
  Culture,
  DeathCause,
  Dynasty,
  EntityRef,
  GenderLaw,
  Government,
  Id,
  Modifier,
  Personality,
  Realm,
  RealmRelation,
  Religion,
  ReligionKind,
  Settlement,
  Sex,
  SuccessionLaw,
  TilePos,
  War,
  WarResult,
  World,
} from './types';

// ---------------------------------------------------------------------------
// Systems & context
// ---------------------------------------------------------------------------

/**
 * A simulation system. Hooks run in module registration order:
 * nature, society, culture, religion, characters, politics, military, powers.
 * `daily` runs every tick; `monthly` when tick % 30 === 0; `yearly` when tick % 360 === 0.
 * Keep `daily` cheap: stagger per-entity work with `(world.tick + entity.id) % period === 0`.
 */
export interface System {
  id: string;
  daily?(world: World): void;
  monthly?(world: World): void;
  yearly?(world: World): void;
}

export interface Apis {
  worldgen: WorldgenApi;
  society: SocietyApi;
  culture: CultureApi;
  religion: ReligionApi;
  characters: CharactersApi;
  politics: PoliticsApi;
  military: MilitaryApi;
  powers: PowersApi;
}

export interface Ctx {
  /** Insertion-ordered monthly work for this day, shared by society, cultures and faiths. */
  settlementsDue(): Iterable<Settlement>;
  world: World;
  /** Seeded RNG whose state is saved with the world. ALL simulation randomness must use it. */
  rng: Rng;
  events: EventBus;
  api: Apis;
  /** Present only in the browser; undefined in headless runs/tests. */
  renderer?: RendererApi;
  /** Register a simulation system (call from install). */
  addSystem(system: System): void;
  /** Allocate a fresh entity id. */
  newId(): Id;
  /** Append to the history log and emit the 'chronicle' event. */
  chronicle(entry: Omit<ChronicleEntry, 'id' | 'tick'>): void;
  /**
   * Create a brand-new people at a tile: culture + religion + realm + ruler + first settlement.
   * Implemented by core (bootstrap.ts) on top of the module APIs. Returns null if the tile is unusable.
   */
  spawnTribe(x: number, y: number, opts?: SpawnTribeOpts): Settlement | null;
}

export interface SpawnTribeOpts {
  cultureId?: Id; // reuse an existing culture instead of inventing one
  religionId?: Id;
  pop?: number;
}

/** Every module exports `install(ctx)` from its index.ts: assign ctx.api.<name>, addSystem, subscribe to events. */
export type ModuleInstall = (ctx: Ctx) => void;

/** Catalogue entry for UI display (traits, tenets, traditions, innovations, ethos...). */
export interface InfoEntry {
  id: string;
  name: string;
  desc: string;
  /** A single emoji or short glyph. */
  icon?: string;
  /** For traits: positive / negative / neutral colouring. */
  tone?: 'good' | 'bad' | 'neutral';
}

/**
 * Shared modifier keys. `culture.modifier`, `religion.modifier` and Modifier.effects use these.
 * Multiplicative keys return a delta around 0 (e.g. +0.15 = +15%); callers apply (1 + sum).
 */
export const MOD_KEYS = [
  'popGrowth', // settlement growth rate
  'foodYield',
  'taxIncome',
  'tradeIncome',
  'buildSpeed',
  'techSpeed',
  'armyQuality',
  'armyMorale',
  'manpower',
  'fortification',
  'stability',
  'unrest', // additive points per month
  'legitimacy',
  'expansionDesire', // appetite for settling new land
  'warDesire', // appetite for aggressive war
  'navalRange', // willingness/ability to cross water
  'conversionPower', // how well this faith converts others
  'conversionResist', // how well it resists conversion
  'assimilationPower',
  'assimilationResist',
  'fervor',
  'health', // character health / plague resistance
  'fertility',
  'prestige',
  'piety',
] as const;
export type ModKey = (typeof MOD_KEYS)[number];

// ---------------------------------------------------------------------------
// worldgen / nature  (src/worldgen)
// ---------------------------------------------------------------------------

export interface WorldgenOpts {
  /** 0..1 fraction of the map that is land (default ~0.4). */
  landFraction?: number;
  /** 'continents' | 'pangaea' | 'archipelago' */
  layout?: 'continents' | 'pangaea' | 'archipelago';
  /** -1 cold .. 1 hot world */
  temperature?: number;
  /** -1 dry .. 1 wet world */
  moisture?: number;
  /**
   * Use this ready-made terrain (the Earth map, a real place) instead of generating one. Its size must
   * match the world's; every other option is ignored.
   */
  terrain?: TerrainData;
}

export interface WorldgenApi {
  /** Fill every terrain layer of a freshly allocated world (height, biome, flora, rivers, resources...). */
  generate(world: World, opts?: WorldgenOpts): void;
  /**
   * Recompute biome/coast/flora validity for a rectangle after heights, temperature or moisture were
   * edited (terraforming, floods, eruptions). Marks affected chunks dirty. Inclusive bounds, clamped.
   */
  reclassify(x0: number, y0: number, x1: number, y1: number): void;
  /** 0..1 how suitable a tile is for a settlement (0 for water / ice / high mountain). */
  habitability(x: number, y: number): number;
  /** Pick up to `count` good, mutually distant land tiles for starting tribes. */
  findSpawnSites(count: number, minDistance: number): TilePos[];
}

// ---------------------------------------------------------------------------
// society: settlements, population, economy, territory  (src/society)
// ---------------------------------------------------------------------------

export interface FoundSettlementOpts {
  x: number;
  y: number;
  realmId: Id;
  cultureId: Id;
  religionId: Id;
  pop: number;
  name?: string;
}

export interface SocietyApi {
  /**
   * Create a settlement on a free land tile. Adds it to realm.settlementIds, sets realm.capitalId if
   * the realm has none (-1), claims starting tiles, places the first structures and emits
   * 'settlementFounded'. Returns null if the tile is water/occupied/too close to another settlement.
   */
  foundSettlement(opts: FoundSettlementOpts): Settlement | null;
  /**
   * Remove a settlement: frees its tiles, turns structures into ruins, removes it from its realm's
   * settlementIds and emits 'settlementDestroyed' (politics reacts: new capital / realm collapse).
   */
  destroySettlement(settlementId: Id, cause: string): void;
  /** Kill `amount` people (clamped). Destroys the settlement if it is wiped out. Returns deaths. */
  applyPopLoss(settlementId: Id, amount: number, cause: string): number;
  /**
   * Physical destruction around a tile (meteor, quake, sack): razes structures with probability
   * `severity` (0..1), kills pop proportionally, raises devastation. Used by powers and military.
   */
  damageArea(x: number, y: number, radius: number, severity: number, cause: string): void;
  /** Start an epidemic in a settlement; it then spreads along trade links and proximity. */
  startPlague(settlementId: Id, virulence: number): void;
  /** Settlement whose territory contains the tile, or null. */
  settlementAt(x: number, y: number): Settlement | null;
  /** Nearest settlement to a tile within maxDist tiles (straight-line), or null. */
  nearestSettlement(x: number, y: number, maxDist: number): Settlement | null;
  /** Place a specific structure for a settlement on the best free tile it owns. Returns tile index or -1. */
  build(settlementId: Id, structure: number, level?: number): number;
  /**
   * Stand ownerless buildings and roads on a fresh world (a real place's streets and houses), before
   * any people arrive. Layers are indexed like the world's; water tiles are skipped. Whoever later
   * claims a tile inherits what stands on it.
   */
  placeScenery(layers: { structure?: Uint8Array; structureVariant?: Uint8Array; road?: Uint8Array }): void;
}

// ---------------------------------------------------------------------------
// culture  (src/culture)
// ---------------------------------------------------------------------------

export interface CreateCultureOpts {
  originX: number;
  originY: number;
  /** If set the new culture diverges from this parent (inherits language family, drifts values). */
  parentId?: Id;
  /** Second parent for hybrid cultures. */
  hybridWithId?: Id;
  name?: string;
}

export type NameKind = 'place' | 'dynasty' | 'deity' | 'realm' | 'word';

export interface CultureApi {
  createCulture(opts: CreateCultureOpts): Culture;
  /** Generate a personal name in the culture's language. */
  personName(cultureId: Id, sex: Sex): string;
  /** Generate another kind of name in the culture's language ('word' = generic proper noun). */
  name(cultureId: Id, kind: NameKind): string;
  /** 0..1 how well culture `a` accepts culture `b` (1 = same, high within a heritage group). */
  acceptance(aId: Id, bId: Id): number;
  /** Sum of the culture's ethos/tradition/innovation effects for a modifier key (delta around 0). */
  modifier(cultureId: Id, key: ModKey): number;
  traditionInfo(id: string): InfoEntry;
  innovationInfo(id: string): InfoEntry;
  ethosInfo(ethos: string): InfoEntry;
  eraName(era: number): string;
  /**
   * Bring a culture up to `era` at once (never backwards): grants the innovations of every earlier era,
   * chronicles it and emits `cultureEraAdvanced`. Used for advanced starts and divine inspiration.
   */
  advanceToEra(cultureId: Id, era: number): void;
}

// ---------------------------------------------------------------------------
// religion  (src/religion)
// ---------------------------------------------------------------------------

export interface CreateReligionOpts {
  /** Culture whose language names the faith and its gods. */
  cultureId: Id;
  originX: number;
  originY: number;
  /** If set, the new faith is a schism/heresy/reformation of this parent. */
  parentId?: Id;
  founderId?: Id;
  kind?: ReligionKind;
  name?: string;
}

export interface ReligionApi {
  createReligion(opts: CreateReligionOpts): Religion;
  /** 0 (same faith / fully accepted) .. 1 (abomination). Asymmetric: how `a` regards `b`. */
  hostility(aId: Id, bId: Id): number;
  /** May a realm of faith `a` declare holy war on a realm of faith `b`? */
  canHolyWar(aId: Id, bId: Id): boolean;
  /** Sum of the faith's tenet/doctrine effects for a modifier key (delta around 0). */
  modifier(religionId: Id, key: ModKey): number;
  /** Shift `fraction` (0..1) of a settlement's population to the faith; emits change events on flips. */
  convertSettlement(settlementId: Id, religionId: Id, fraction: number): void;
  /** Change a character's faith (records bio, adjusts piety). */
  convertCharacter(characterId: Id, religionId: Id): void;
  /**
   * Break a heresy/new faith out of `parentId` centred on a settlement, led by `founderId` if given
   * (the module creates a prophet otherwise). Used by AI schisms and by the "inspire prophet" power.
   */
  schism(parentId: Id, settlementId: Id, founderId?: Id): Religion;
  /** Adjust how a faith regards the player-god (miracles +, wrath -). Clamped -100..100. */
  addDivineFavor(religionId: Id, delta: number): void;
  tenetInfo(id: string): InfoEntry;
  kindInfo(kind: string): InfoEntry;
}

// ---------------------------------------------------------------------------
// characters & dynasties  (src/characters)
// ---------------------------------------------------------------------------

export interface CreateCharacterOpts {
  cultureId: Id;
  religionId: Id;
  sex?: Sex;
  /** Age in years (default: random adult). */
  age?: number;
  name?: string;
  dynastyId?: Id | null;
  fatherId?: Id | null;
  motherId?: Id | null;
  realmId?: Id | null;
  role?: CharacterRole;
  traits?: string[];
  /** Bias skill rolls, e.g. { martial: 4 }. */
  skillBonus?: Partial<Record<'diplomacy' | 'martial' | 'stewardship' | 'intrigue' | 'learning' | 'prowess', number>>;
}

export interface CharactersApi {
  /** Create a character (inherits traits/skills from parents when given) and emit 'characterBorn' if age 0. */
  createCharacter(opts: CreateCharacterOpts): Character;
  createDynasty(cultureId: Id, founderId: Id | null, name?: string): Dynasty;
  /** Kill a character: sets deathTick/cause, widows spouses, emits 'characterDied' (politics handles succession). */
  kill(characterId: Id, cause: DeathCause, killerId?: Id | null): void;
  /** Total opinion of `aId` toward `bId`, -100..100 (traits, kinship, faith, culture, relations, mods). */
  opinion(aId: Id, bId: Id): number;
  personality(characterId: Id): Personality;
  /** Marry two living characters (handles dynasty of children, spouseIds); emits 'characterMarried'. */
  marry(aId: Id, bId: Id): boolean;
  /**
   * Ordered succession candidates for a character under a law. For elective/theocratic/open laws it
   * returns the eligible pool unranked — politics runs the election.
   */
  heirs(characterId: Id, law: SuccessionLaw, genderLaw: GenderLaw): Id[];
  /** Best available living commander in a realm's court (may create a minor noble). Null if none. */
  pickCommander(realmId: Id): Id | null;
  /** Fill/refresh a realm's council seats from its court; returns the council record. */
  appointCouncil(realmId: Id): Record<string, Id>;
  /** Living characters whose realmId is the given realm. */
  courtOf(realmId: Id): Character[];
  addTrait(characterId: Id, trait: string): void;
  removeTrait(characterId: Id, trait: string): void;
  addModifier(characterId: Id, mod: Modifier): void;
  /** Adjust the persistent opinion `aId` holds toward `bId`. */
  addOpinion(aId: Id, bId: Id, delta: number): void;
  /** Append a line to a character's biography. */
  addBio(characterId: Id, text: string): void;
  /** Move a character (and their minor children) to another court. */
  moveToRealm(characterId: Id, realmId: Id | null): void;
  traitInfo(id: string): InfoEntry;
  /** Display name with title + epithet, e.g. "King Aldric II the Bold". */
  fullName(characterId: Id): string;
}

// ---------------------------------------------------------------------------
// politics: realms, vassalage, diplomacy, succession, strategic AI  (src/politics)
// ---------------------------------------------------------------------------

export interface CreateRealmOpts {
  cultureId: Id;
  religionId: Id;
  /** Existing character to rule; politics creates a ruler (+ dynasty) via characters api if omitted. */
  rulerId?: Id;
  name?: string;
  government?: Government;
  liegeId?: Id | null;
  landless?: boolean;
  color?: number;
}

export type TransferReason = 'conquest' | 'cession' | 'inheritance' | 'revolt' | 'independence' | 'partition' | 'divine';

export interface PoliticsApi {
  /**
   * Create a realm. It may be created before it owns any settlement (capitalId = -1); if `name` is
   * omitted politics names it when its first settlement is founded/attached. Emits 'realmCreated'.
   */
  createRealm(opts: CreateRealmOpts): Realm;
  /** Dissolve a realm: frees vassals, ends its wars via military, unseats ruler, emits 'realmDestroyed'. */
  destroyRealm(realmId: Id, reason: string, absorbedById?: Id | null): void;
  /**
   * Move a settlement between realms: updates settlement.realmId, both realms' settlementIds and
   * capitals, clears occupation, emits 'settlementTransferred'. Destroys the old realm if it is left
   * landless (unless realm.landless). THE ONLY way ownership may change after founding.
   */
  transferSettlement(settlementId: Id, toRealmId: Id, reason: TransferReason): void;
  setRuler(realmId: Id, characterId: Id | null, reason: string): void;
  /** Make `vassalId` a direct vassal of `liegeId` (null = independent). Emits 'vassalageChanged'. */
  setLiege(vassalId: Id, liegeId: Id | null): void;
  /** Relation record of `aId` toward `bId`, created on demand. */
  relation(aId: Id, bId: Id): RealmRelation;
  /** Overall opinion of realm a toward realm b (-100..100): rulers' opinion, faith, culture, history, treaties. */
  opinion(aId: Id, bId: Id): number;
  /** Adjust the lasting diplomatic opinion both ways. */
  addOpinion(aId: Id, bId: Id, delta: number): void;
  /** Independent realms that would join `realmId` if it were attacked (allies; vassals join automatically). */
  alliesOf(realmId: Id): Id[];
  setAlliance(aId: Id, bId: Id, allied: boolean): void;
  addClaim(realmId: Id, settlementId: Id): void;
  /**
   * Start an uprising in a settlement: spawns a landless rebel realm + army (via military) at war with
   * the owner. kind: 'peasant' | 'religious' | 'cultural' | 'noble' | 'independence'.
   */
  triggerRevolt(settlementId: Id, kind: string): Realm | null;
  /** "Kingdom of Avaria" style display name. */
  fullName(realmId: Id): string;
  /** Ruler title for a realm, e.g. "Queen", "High Chief", "Doge". */
  rulerTitle(realmId: Id, sex: Sex): string;
  governmentInfo(gov: string): InfoEntry;
  successionInfo(law: string): InfoEntry;
}

// ---------------------------------------------------------------------------
// military: wars, armies, battles, sieges  (src/military)
// ---------------------------------------------------------------------------

export interface SpawnArmyOpts {
  realmId: Id;
  x: number;
  y: number;
  soldiers: number;
  leaderId?: Id | null;
  isRebel?: boolean;
  warId?: Id | null;
  homeSettlementId?: Id | null;
}

export interface MilitaryApi {
  /**
   * Start a war. Vassals of both leaders and the defender's (then attacker's) allies join. Returns null
   * if illegal (same realm, already at war, truce, vassal attacking own liege without independence CB).
   */
  declareWar(attackerId: Id, defenderId: Id, cb: CasusBelli): War | null;
  /**
   * End a war and enforce the outcome (settlement transfers via politics.transferSettlement,
   * subjugation via politics.setLiege, truces, opinions). Emits 'warEnded'.
   */
  endWar(warId: Id, result: WarResult): void;
  /** Remove one realm from all its wars (e.g. it was destroyed); ends wars left without a side. */
  removeFromWars(realmId: Id): void;
  spawnArmy(opts: SpawnArmyOpts): Army;
  disbandArmy(armyId: Id): void;
  /** Inflict casualties on an army (powers, attrition); destroys it at 0. Returns deaths. */
  damageArmy(armyId: Id, casualties: number, cause: string): number;
  /** Estimated total military power of a realm incl. unraised levies and vassals (AI evaluations). */
  strength(realmId: Id): number;
  /** Active wars a realm takes part in. */
  warsOf(realmId: Id): War[];
  areAtWar(aId: Id, bId: Id): boolean;
  /** Which side a realm fights on in a war, or null. */
  sideOf(warId: Id, realmId: Id): 'attacker' | 'defender' | null;
}

// ---------------------------------------------------------------------------
// powers: the god-player's toolbox  (src/powers)
// ---------------------------------------------------------------------------

export type PowerCategory = 'terrain' | 'nature' | 'life' | 'bless' | 'wrath' | 'fate';

export interface PowerDef {
  id: string;
  name: string;
  category: PowerCategory;
  /** Single emoji used on the toolbar button. */
  icon: string;
  desc: string;
  /** Divine power cost per use (per stroke step for continuous brushes). */
  cost: number;
  /**
   * 'brush'  — applied to an area; held+dragged repeats (terraforming, painting).
   * 'point'  — single click on a tile (meteor, spawn tribe).
   * 'entity' — click resolves to the settlement/realm/character at the tile (bless, incite war).
   */
  target: 'brush' | 'point' | 'entity';
  /** Default / min / max brush radius in tiles (brush + point powers with area). */
  radius: number;
  minRadius: number;
  maxRadius: number;
}

export interface PowerUse {
  x: number;
  y: number;
  radius: number;
  /** True on mouse-down, false for subsequent drag steps of the same stroke. */
  first: boolean;
  /** Optional explicit target (UI inspector buttons, e.g. "smite this character"). */
  ref?: EntityRef;
  /** Optional second target for two-party powers (incite war between A and B). */
  ref2?: EntityRef;
}

export interface PowerResult {
  ok: boolean;
  /** Short feedback shown by the UI when it fails or does something notable. */
  message?: string;
}

export interface PowersApi {
  list(): PowerDef[];
  get(id: string): PowerDef | undefined;
  canAfford(id: string): boolean;
  use(id: string, use: PowerUse): PowerResult;
}

// ---------------------------------------------------------------------------
// renderer (browser only)  (src/render)
// ---------------------------------------------------------------------------

export type MapMode = 'terrain' | 'political' | 'culture' | 'religion' | 'population' | 'unrest';

/** A rectangle in CSS pixels relative to the map. */
export interface MapRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Position within the recorded part of a watched battle, in tactical steps. */
export interface BattleTimeline {
  position: number;
  last: number;
  replaying: boolean;
}

/** Relative replay position just before this day's first recorded action. */
export interface BattleReviewDay {
  day: number;
  position: number;
  losses: [number, number];
}

export interface CameraState {
  x: number; // focused tile coords (float)
  y: number;
  zoom: number;
  rotation: number; // quarter turns 0..3
  elevation?: number; // focus plane after free panning
}

export interface RenderSettings {
  quality: 'fast' | 'balanced' | 'fine';
  motion: boolean;
  labels: boolean;
  shadows: boolean;
}

export type ViewAction = 'home' | 'left' | 'right' | 'in' | 'out';

export interface RendererApi {
  configure(settings: RenderSettings): void;
  /** Keep projected names clear of open HUD panels. */
  setLabelObstacles(bounds: readonly MapRect[]): void;
  /** Coordinate camera input with modal UI and armed tools. */
  setInput(options: { blocked?: boolean; painting?: boolean }): void;
  navigate(action: ViewAction): void;
  /** Viewport corners on the camera's focus plane for the minimap. */
  viewCorners(): TilePos[];
  /** Create the canvas inside `container` and start listening to camera input on it. */
  mount(container: HTMLElement): void;
  /** Draw one frame. `dt` = real seconds since last frame. Reads ctx.world directly. */
  render(dt: number, daysPerSecond?: number): void;
  /** Keep a reviewable history of the selected battle until Watch closes. */
  watchBattle(id: Id | null): void;
  /** Prioritise the selected formation over other on-map labels. */
  highlightRegiment(id: Id | null): void;
  /** Hit-test a map battle, or the watched field when the ID is omitted. */
  pickRegiment(clientX: number, clientY: number, battleId?: Id): Id | null;
  battleView(id: Id): Battle | undefined;
  /** Available while reviewing a completed battle, until Watch mode closes. */
  battleTimeline(): BattleTimeline | null;
  /** Group only the observed portion of the battle, including partial days. */
  battleReview(): BattleReviewDay[];
  seekBattle(position: number): void;
  /** Returns true if the camera was moved. */
  focusBattle(b: Battle, bounds: MapRect, fit: boolean, regiment?: Id | null): boolean;
  resize(): void;
  /** Tile under a client-space point (accounts for terrain height), or null if off-map. */
  pickTile(clientX: number, clientY: number, buildings?: boolean): TilePos | null;
  setMapMode(mode: MapMode): void;
  getMapMode(): MapMode;
  /** Brush/hover cursor: highlights tiles within `radius` of the tile; null hides it. */
  setCursor(tile: TilePos | null, radius?: number, color?: number): void;
  /** Persistent highlight of the selected entity (settlement territory, realm borders, army/unit ring). */
  setSelection(ref: EntityRef | null): void;
  /** Pan the camera to a tile (smoothly unless instant). */
  focus(x: number, y: number, instant?: boolean): void;
  getCamera(): CameraState;
  setCamera(state: Partial<CameraState>): void;
  /** Project a tile (at its terrain height) to client-space pixels, or null if off-screen. */
  tileToScreen(x: number, y: number): { x: number; y: number } | null;
  /** The canvas element (UI attaches tool/selection pointer handlers to it). */
  canvas(): HTMLCanvasElement;
  dispose(): void;
}

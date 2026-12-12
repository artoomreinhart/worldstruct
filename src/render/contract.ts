// ============================================================================
// Contract between the render core (src/render/*.ts) and the model/effects
// libraries (src/render/models, src/render/effects).
//
// Look: 2.5D — real 3D voxel-style geometry drawn by an orthographic isometric
// camera into a LOW-RESOLUTION render target that is upscaled with nearest
// filtering, so every 3D object reads as chunky pixel art.
//
// Render space: X = tile x, Z = tile y, Y = up. One tile = 1 unit. Terrain top
// of a tile at height level h is at Y = h * HEIGHT_STEP. Tile (x, y) spans
// [x - 0.5, x + 0.5] on X and [y - 0.5, y + 0.5] on Z (tile centre = integer).
// ============================================================================

import type * as THREE from 'three';
import type { ArchStyle, EffectSpec } from '../core/types';

export type ModelKind =
  // ---- structures (see Structure in core/constants); `level` 0..3, `style` = culture.archStyle ----
  | 'house'
  | 'farm'
  | 'pasture'
  | 'lumber_camp'
  | 'mine'
  | 'dock'
  | 'market'
  | 'workshop'
  | 'granary'
  | 'shrine'
  | 'temple'
  | 'palace'
  | 'fort'
  | 'barracks'
  | 'library'
  | 'monument'
  | 'tomb'
  | 'tower'
  | 'holy_site'
  | 'ruin'
  // ---- flora & terrain props (variant picks a shape) ----
  | 'tree_oak'
  | 'tree_pine'
  | 'tree_palm'
  | 'tree_jungle'
  | 'tree_savanna'
  | 'tree_dead'
  | 'cactus'
  | 'bush'
  | 'reeds'
  | 'rock'
  | 'boulder_snow'
  | 'resource_marker' // small pile/ore prop; variant = Resource id
  // ---- movers ----
  | 'army' // a few soldiers + a banner; tint = realm colour
  | 'army_rebel'
  | 'settler' // wagon + walkers
  | 'caravan' // pack animals
  | 'missionary'
  | 'refugee'
  | 'pilgrim'
  | 'ship'
  | 'herd' // variant = species (deer, sheep, bison, horses, camels...)
  | 'predator' // variant = wolf, bear, big cat
  | 'wild_body' | 'wild_head' | 'wild_leg' | 'wild_distant' // 6 herd species followed by 3 predators
  | 'monster'
  // ---- battlefield figures (tactical battles) ----
  // One figure stands for several men. `style` = the army culture's archStyle (equipment flavour),
  // tint = realm colour (shields, tunics, plumes). `variant` is the animation pose:
  // 0 = standing/ready, 1 = mid-stride, 2 = striking / loosing. All face +X.
  | 'soldier_infantry'
  | 'soldier_spear'
  | 'soldier_archer'
  | 'soldier_skirmisher'
  | 'soldier_cavalry'
  | 'soldier_horse_archer'
  | 'soldier_guard'
  | 'soldier_general' // mounted commander with a plume/cloak; variant as above
  | 'corpse' // a fallen soldier lying flat (variants for shape)
  | 'regiment_banner' // small standard carried by a regiment; tint = realm colour
  | 'arrow' // a single arrow/javelin, pointing +X, tiny
  | 'projectile' // later-age missile, pointing +X, tiny; variant = index into PROJECTILE_KINDS
  // ---- misc ----
  | 'flame' // small fire for burning tiles (render core animates scale)
  | 'banner' // capital/holy-site flag pole; tint = owner colour
  | 'siege_camp';

export interface ModelSpec {
  kind: ModelKind;
  /** Architecture style for structures (ignored by others). */
  style?: ArchStyle;
  /** Structure level 0..3 (bigger/fancier). */
  level?: number;
  /** Shape variant; the library wraps it modulo variants(kind). */
  variant?: number;
  /**
   * Tech age 0..5 (core/constants TECH_AGE_NAMES). Ages 1..5 use the generators in models/eras/;
   * a kind without an era generator keeps its classic look.
   */
  age?: number;
  /** Pre-industrial era 0..5. Omitted for the traditional architecture-kit preview. */
  era?: number;
}

/**
 * Procedural voxel-style model library.
 *
 * Geometry requirements (the render core instances these with ONE shared material):
 *  - THREE.BufferGeometry, non-indexed or indexed, built from axis-aligned boxes on a 1/16-tile voxel
 *    grid so it reads as pixel art; origin at the bottom-centre of the tile, +Y up.
 *  - Fits the tile footprint: |x|,|z| <= 0.5 (most structures ~0.8 wide). Heights: hut 0.35, house 0.5,
 *    temple/palace up to 1.2, monument up to 1.6, trees 0.5..1.1, people ~0.22, animals ~0.2.
 *  - Attributes: `position`, `normal`, `color` (normalized linear RGB in the working colour
 *    space) and `tint` (one normalized value per vertex: 0 = keep vertex colour, 1 = replace with the
 *    per-instance tint colour — roofs/banners/trim take the realm or faith colour).
 *  - Geometries are cached by spec and never mutated after being returned.
 */
export interface ModelLibrary {
  get(spec: ModelSpec): THREE.BufferGeometry;
  /** Number of distinct shape variants available for a kind (>= 1). */
  variants(kind: ModelKind): number;
  dispose(): void;
}

/** View info the render core passes so effects can billboard / cull / stay pixel-aligned. */
export interface EffectsFrame {
  /** Real seconds since last frame. */
  dt: number;
  camera: THREE.Camera;
  /** Terrain top Y (render units) at a tile, incl. water surface for sea tiles. */
  groundY(x: number, y: number): number;
}

/**
 * Transient visual effects (meteors, lightning, fire, smoke, blessings, battles...). Owns its own
 * meshes inside the group it is given; the render core adds that group to the scene.
 */
export interface EffectsLayer {
  readonly group: THREE.Group;
  spawn(effect: EffectSpec): void;
  update(frame: EffectsFrame): void;
  /** Current screen-shake amplitude in tile units (render core offsets the camera by this). */
  shake(): number;
  /** Extra white flash 0..1 for lightning/meteor impacts (render core blends it in the upscale pass). */
  flash(): number;
  dispose(): void;
}

// Shared palette and tiny-figure parts for the later-age troop models. Voxel units (1/16 tile), everything faces +X.
//
// Realm colour: `tinted()` boxes take the per-instance colour; `shade()` takes a darker mix of it, so a unit in
// drab fatigues still reads as one side or the other from above.
import type { VoxelBuilder } from '../builder';

export type Pose = number; // 0 ready, 1 moving, 2 attacking
export type TroopGen = (b: VoxelBuilder, pose: Pose) => void;

export const SKIN = 0xe0b48c, DARK = 0x2e2a2c, BOOT = 0x1c1818, WOOD = 0x7a5230, WOOD_D = 0x4a3220;
export const STEEL = 0xc4cad4, STEEL_D = 0x6c7480, GOLD = 0xe8bc48, BRASS = 0xc89838, WHITE = 0xece8dc;
export const GUNMETAL = 0x2c2e34, TRACK = 0x1c1a1a, RUBBER = 0x242224, GLASS = 0x8cd0ec;
export const OLIVE = 0x667040, OLIVE_D = 0x434a2a, KHAKI = 0x928556, GHILLIE = 0x55622c;
export const TAN = 0xb29c74, TAN_D = 0x7a6a4e, GREY = 0x868c94, GREY_D = 0x4a5058;
// fusion age: white ceramic armour and cyan light
export const CERAMIC = 0xd8dee8, ALLOY = 0x626c80, ALLOY_D = 0x363e4e, CYAN = 0x48f4ff, CYAN_D = 0x1ca8d8;
// stellar age: obsidian and gold with violet light
export const VOID = 0x241e3c, VOID_L = 0x443870, VIOLET = 0xc478ff, PINK = 0xff70dc, STARWHITE = 0xf2f6ff;
// weapon light
export const FLASH = 0xffd040, FLASH_W = 0xfff6c8, FLASH_O = 0xff8420, SMOKE = 0xcfcac0, SMOKE_D = 0x8a857c;
export const SHADOW = 0x1c2418, CHAR = 0x24201e, CHAR_L = 0x46403a, EMBER = 0xff6a18;

/** Part in the full realm colour. */
export function tinted(b: VoxelBuilder, x: number, y: number, z: number, w: number, h: number, d: number): void {
  b.box(x, y, z, w, h, d, 0xffffff, 1);
}

/** Part in a darkened realm colour (k = how much of the realm colour shows through). */
export function shade(b: VoxelBuilder, x: number, y: number, z: number, w: number, h: number, d: number, k = 0.72): void {
  b.box(x, y, z, w, h, d, 0x101010, k);
}

/** Two one-voxel-high legs; pose 1 strides. */
export function legs(b: VoxelBuilder, p: Pose, col = DARK): void {
  if (p === 1) {
    b.box(0, 0, -1, 2, 1, 1, col);
    b.box(-2, 0, 0, 2, 1, 1, col);
  } else {
    b.box(-1, 0, -1, 2, 1, 1, col);
    b.box(-1, 0, 0, 2, 1, 1, col);
  }
}

/** Face on the front of a head box whose bottom is at height y. */
export function face(b: VoxelBuilder, x: number, y: number, z = -0.5, col = SKIN): void {
  b.decal('px', x, z, y, 1, 0.55, col);
}

/** A gun muzzle flash whose back face sits at x: a bright core with a spark above and to one side. */
export function muzzle(b: VoxelBuilder, x: number, y: number, z: number, core = FLASH_W, outer = FLASH): void {
  b.box(x, y, z, 1, 1, 1, core);
  b.box(x + 1, y, z, 1, 1, 1, outer);
  b.box(x, y + 1, z, 1, 1, 1, outer);
  b.box(x, y, z + 1, 1, 1, 1, outer);
}

/** A big gun's blast: fireball (size s) with a lick of smoke on top. Back face at x, centred on (y, z=0). */
export function blast(b: VoxelBuilder, x: number, y: number, len = 2, core = FLASH_W, outer = FLASH): void {
  b.box(x, y, -1, len, 1, 2, core);
  b.box(x, y + 1, -1, len, 1, 2, outer);
  b.box(x, y, -2, 1, 1, 1, outer);
  b.box(x, y, 1, 1, 1, 1, outer);
  b.box(x, y + 2, 0, 1, 1, 1, SMOKE);
}

/** Dark patch on the ground under a flier. */
export function shadow(b: VoxelBuilder, x: number, z: number, w: number, d: number): void {
  b.decal('py', 0, x, z, w, d, SHADOW);
}

/** A standing gun-crew figure, one voxel thick, with its min corner at (x, z). */
export function crew(b: VoxelBuilder, x: number, z: number, hat: number, trousers = DARK, y = 0): void {
  b.box(x, y, z, 1, 1, 2, trousers);
  tinted(b, x, y + 1, z, 1, 2, 2);
  b.box(x, y + 3, z, 1, 1, 2, hat);
  b.decal('px', x + 1, z + 0.5, y + 3, 1, 0.55, SKIN);
}

/** A cross-shaped spoked wheel (3 tall) in the x/y plane at depth z. */
export function spokeWheel(b: VoxelBuilder, x: number, z: number, col = WOOD_D): void {
  b.box(x - 1, 1, z, 1, 1, 1, col);
  b.box(x, 0, z, 1, 3, 1, col);
  b.box(x + 1, 1, z, 1, 1, 1, col);
  b.decal(z < 0 ? 'nz' : 'pz', z < 0 ? z : z + 1, x, 1, 1, 1, BRASS);
}

/** A rubber tyre 2 long, `h` tall, one thick. */
export function tyre(b: VoxelBuilder, x: number, z: number, h = 2): void {
  b.box(x, 0, z, 2, h, 1, RUBBER);
  if (h > 1) b.decal(z < 0 ? 'nz' : 'pz', z < 0 ? z : z + 1, x + 0.5, 0.5, 1, 1, STEEL_D);
}

/**
 * Caterpillar tracks along both sides: x0..x0+len, 2 tall, 2 wide, with their inner edge at |z| = inner.
 * The road wheels shift with the pose so a moving column's tracks seem to turn.
 */
export function tracks(b: VoxelBuilder, x0: number, len: number, inner: number, p: Pose): void {
  b.box(x0, 0, -inner - 2, len, 2, 2, TRACK);
  b.box(x0, 0, inner, len, 2, 2, TRACK);
  const off = p === 1 ? 1.5 : 0.5;
  for (let x = x0 + off; x + 1 < x0 + len; x += 3) {
    b.decal('pz', inner + 2, x, 0.4, 1.4, 1.1, STEEL_D);
    b.decal('nz', -inner - 2, x, 0.4, 1.4, 1.1, STEEL_D);
  }
}

/** Tyres on both sides at |z| = 4 for each x; the hubs catch the light on the "moving" pose. */
export function rollingWheels(b: VoxelBuilder, xs: number[], p: Pose): void {
  for (const x of xs) {
    tyre(b, x, -4, 2);
    tyre(b, x, 3, 2);
    if (p === 1) {
      b.decal('pz', 4, x, 1.35, 2, 0.4, STEEL);
      b.decal('nz', -4, x, 1.35, 2, 0.4, STEEL);
    }
  }
}

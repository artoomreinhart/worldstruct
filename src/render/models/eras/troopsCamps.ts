// Strategic-map pieces for tech ages 1..5: marching armies, rebel bands and siege camps.
// Armies are built from the same figures that fight the battles, so an army on the map looks like what deploys.
import type { Face, VoxelBuilder } from '../builder';
import type { Gen } from '../kit';
import { INDUSTRIAL } from './troopsIndustrial';
import { MODERN } from './troopsModern';
import { INFORMATION, quadcopter } from './troopsInformation';
import { FUSION } from './troopsFusion';
import { STELLAR } from './troopsStellar';
import {
  ALLOY, ALLOY_D, CERAMIC, crew, CYAN, CYAN_D, DARK, FLASH, FLASH_O, GLASS, GOLD, GREY_D, GUNMETAL, KHAKI,
  legs, OLIVE, OLIVE_D, PINK, SKIN, STARWHITE, TAN, TAN_D, tinted, shade, tyre, VIOLET, VOID, VOID_L, WOOD,
  WOOD_D, shadow, type TroopGen,
} from './troopsParts';

/** A view of the builder that shifts everything added through it by (dx, dz). */
export function offset(b: VoxelBuilder, dx: number, dz: number): VoxelBuilder {
  const view = {
    box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, tint = 0) {
      b.box(x + dx, y, z + dz, w, h, d, color, tint);
      return view;
    },
    decal(face: Face, plane: number, u: number, v: number, w: number, h: number, color: number, tint = 0) {
      if (face === 'py') b.decal(face, plane, u + dx, v + dz, w, h, color, tint);
      else if (face === 'px' || face === 'nx') b.decal(face, plane + dx, u + dz, v, w, h, color, tint);
      else b.decal(face, plane + dz, u + dx, v, w, h, color, tint);
      return view;
    },
  };
  return view as unknown as VoxelBuilder;
}

const place = (b: VoxelBuilder, fn: TroopGen, x: number, z: number): void => fn(offset(b, x, z), 0);

/** The army's flag: a tall pole with a big realm-coloured cloth streaming behind it. */
function armyFlag(b: VoxelBuilder, x: number, z: number, age: number): void {
  const pole = age === 1 ? WOOD_D : age <= 3 ? GUNMETAL : age === 4 ? CERAMIC : GOLD;
  b.box(x, 0, z, 1, 15, 1, pole);
  tinted(b, x + 1, 9, z, 5, 5, 1);
  if (age >= 4) {
    b.box(x + 1, 14, z, 5, 1, 1, age === 4 ? CYAN : VIOLET);
    b.box(x + 1, 8, z, 5, 1, 1, age === 4 ? CYAN_D : PINK);
  } else {
    b.decal('pz', z + 1, x + 2, 10.5, 2, 2, GOLD);
    b.decal('nz', z, x + 2, 10.5, 2, 2, GOLD);
  }
  b.box(x, 15, z, 1, 1, 1, age >= 4 ? STARWHITE : GOLD);
}

const army: Gen = (b, a) => {
  switch (a.age ?? 1) {
    case 1:
      for (const [x, z] of [[3, -5], [3, -1], [-2, -5], [-2, -1]]) place(b, INDUSTRIAL.infantry, x, z);
      place(b, INDUSTRIAL.guard, 3, 4);
      armyFlag(b, -6, 4, 1);
      break;
    case 2:
      place(b, MODERN.cavalry, -1, -3);
      place(b, MODERN.infantry, 3, 4);
      place(b, MODERN.infantry, -1, 6);
      armyFlag(b, -8, 4, 2);
      break;
    case 3:
      place(b, INFORMATION.cavalry, -1, -3);
      place(b, INFORMATION.guard, 4, 5);
      place(b, INFORMATION.guard, 0, 5);
      quadcopter(offset(b, 3, 3), 0, 11, 0);
      armyFlag(b, -8, 4, 3);
      break;
    case 4:
      place(b, FUSION.cavalry, 0, -3);
      place(b, FUSION.infantry, 3, 5);
      place(b, FUSION.infantry, -3, 5);
      armyFlag(b, -8, 5, 4);
      break;
    default:
      for (const [x, z] of [[4, -4], [4, 3], [-1, -2]]) place(b, STELLAR.infantry, x, z);
      place(b, STELLAR.spear, -1, 5);
      place(b, STELLAR.guard, -6, 2);
      armyFlag(b, -7, -5, 5);
  }
};

/** An irregular: mismatched clothes, a realm-coloured armband and whatever weapon came to hand. */
function irregular(b: VoxelBuilder, x: number, z: number, coat: number, weapon: number, glow?: number): void {
  const o = offset(b, x, z);
  legs(o, 0, DARK);
  o.box(-1, 1, -1, 2, 2, 2, coat);
  tinted(o, -1, 2, 1, 2, 1, 1); // armband
  o.box(-1, 3, -1, 2, 1, 2, SKIN);
  o.box(-1, 4, -1, 2, 1, 2, 0x7a2a22); // red headscarf
  o.box(1, 2, -1, 3, 1, 1, weapon);
  if (glow !== undefined) o.box(4, 2, -1, 1, 1, 1, glow);
}

/** A rag flag on a crooked pole, daubed with a black mark. */
function ragFlag(b: VoxelBuilder, x: number, z: number): void {
  b.box(x, 0, z, 1, 12, 1, WOOD_D);
  b.box(x + 1, 7, z, 4, 4, 1, 0x7a2a22);
  b.box(x + 2, 6, z, 1, 1, 1, 0x7a2a22);
  b.box(x + 4, 6, z, 1, 1, 1, 0x7a2a22);
  b.decal('pz', z + 1, x + 2, 8, 2, 2, 0x1a1210);
}

const armyRebel: Gen = (b, a) => {
  const age = a.age ?? 1;
  const coats = [0x7a5a3a, 0x5a6a42, 0x8a6a52, 0x5a5048];
  if (age === 1) {
    [[2, -6], [-1, -2], [3, 1], [-4, -6], [-3, 3]].forEach(([x, z], i) => irregular(b, x, z, coats[i % 4], i % 2 ? WOOD : GUNMETAL));
    ragFlag(b, -7, 0);
    return;
  }
  if (age <= 3) {
    // a "technical": a pickup with a gun in the bed
    for (const x of [-5, 2]) {
      tyre(b, x, -6, 2);
      tyre(b, x, -1, 2);
    }
    const paint = age === 2 ? 0x7a6248 : 0xb4a890;
    b.box(-6, 1, -5, 11, 2, 4, paint);
    b.box(0, 3, -5, 3, 2, 4, paint);
    b.decal('px', 3, -4.5, 3.4, 3, 1, GLASS);
    tinted(b, 0, 5, -5, 3, 1, 4);
    b.box(-4, 3, -4, 1, 2, 1, GUNMETAL);
    b.box(-4, 5, -4, 4, 1, 1, GUNMETAL);
    crew(b, -6, -4, 0x7a2a22, DARK, 3);
    irregular(b, 3, 3, coats[0], GUNMETAL);
    irregular(b, -2, 5, coats[1], GUNMETAL);
    irregular(b, 4, 6, coats[2], WOOD);
    ragFlag(b, -7, 1);
    return;
  }
  const glow = age === 4 ? CYAN : PINK;
  // a salvaged hover skiff
  shadow(b, -5, -6, 10, 5);
  b.box(-4, 1, -5, 8, 1, 3, age === 4 ? CYAN_D : VIOLET);
  b.box(-6, 2, -6, 11, 2, 5, 0x6a5848);
  b.box(5, 2, -5, 2, 1, 3, 0x82705a);
  shade(b, -6, 4, -6, 5, 1, 5, 0.5);
  b.box(0, 4, -4, 2, 2, 2, GREY_D);
  b.box(2, 5, -3, 5, 1, 1, ALLOY_D);
  b.box(7, 5, -3, 1, 1, 1, glow);
  irregular(b, 3, 1, coats[3], ALLOY, glow);
  irregular(b, -2, 5, coats[1], ALLOY_D, glow);
  irregular(b, 3, 6, coats[0], ALLOY, glow);
  ragFlag(b, -7, 1);
};

/** A ridge tent along x with a realm-coloured ridge band. */
function tent(b: VoxelBuilder, x: number, z: number, canvas: number): void {
  b.box(x, 0, z, 5, 1, 5, canvas);
  b.box(x, 1, z + 1, 5, 1, 3, canvas);
  tinted(b, x, 2, z + 2, 5, 1, 1);
  b.decal('px', x + 5, z + 1.8, 0, 1.4, 1.6, 0x2a241c);
}

/** A curtain of bags or baskets with a stepped top. */
function rampart(b: VoxelBuilder, x: number, z: number, n: number, col: number, cap: number): void {
  for (let i = 0; i < n; i++) {
    const zz = z + i * 3;
    b.box(x, 0, zz, 2, 2, 2, col);
    b.box(x, 0, zz + 2, 2, 1, 1, col);
    b.box(x, 2, zz, 2, 1, 2, cap);
  }
}

function campfire(b: VoxelBuilder, x: number, z: number): void {
  b.box(x, 0, z, 2, 1, 2, 0x3a2a1a);
  b.box(x, 1, z, 1, 1, 1, FLASH_O);
  b.box(x + 1, 1, z + 1, 1, 2, 1, FLASH);
}

const siegeCamp: Gen = (b, a) => {
  switch (a.age ?? 1) {
    case 1: // canvas tents, gabions, a siege cannon and a cooking fire
      tent(b, -8, -8, 0xe2d8bc);
      tent(b, -8, 3, 0xd6caa8);
      rampart(b, 6, -8, 2, 0x8a6a40, 0x6a5a3a);
      rampart(b, 6, 2, 2, 0x8a6a40, 0x6a5a3a);
      place(b, INDUSTRIAL.archer, 2, 0);
      campfire(b, -8, -1);
      armyFlag(b, 0, 6, 1);
      break;
    case 2: // sandbags, olive tents and a dug-in howitzer
      tent(b, -8, -8, OLIVE);
      tent(b, -8, 3, OLIVE_D);
      rampart(b, 6, -8, 2, KHAKI, 0xa89c6c);
      rampart(b, 6, 2, 2, KHAKI, 0xa89c6c);
      place(b, MODERN.archer, 1, 0);
      b.box(-6, 0, -1, 2, 2, 3, 0x6a5a3a); // ammunition
      armyFlag(b, 0, 6, 2);
      break;
    case 3: // blast walls, a container command post with a radar, and a rocket truck
      b.box(-8, 0, -8, 8, 3, 5, TAN_D);
      tinted(b, -8, 3, -8, 8, 1, 5);
      b.decal('px', 0, -7, 0, 2, 2.4, 0x2a241c);
      b.box(-6, 4, -6, 1, 3, 1, GREY_D);
      b.box(-7, 6, -8, 1, 4, 5, 0xe6e8ec);
      rampart(b, 6, -8, 5, TAN, 0xc8b898);
      place(b, INFORMATION.archer, -1, 2);
      armyFlag(b, 1, -5, 3);
      break;
    case 4: // shelter domes behind a force fence, with a plasma mortar
      for (const z of [-8, 3]) {
        b.box(-8, 0, z, 6, 2, 5, CERAMIC);
        tinted(b, -7, 2, z + 1, 4, 1, 3);
        b.box(-6, 3, z + 2, 2, 1, 1, CYAN);
      }
      for (const z of [-8, -1, 6]) {
        b.box(6, 0, z, 2, 6, 2, ALLOY);
        b.box(6, 6, z, 2, 1, 2, CYAN);
      }
      for (const z of [-6, 1]) {
        b.box(7, 1, z, 1, 1, 5, CYAN_D);
        b.box(7, 4, z, 1, 1, 5, CYAN_D);
      }
      place(b, FUSION.archer, -1, 0);
      armyFlag(b, -1, -7, 4);
      break;
    default: // obsidian pylons round a beacon that hurls its light into the sky
      for (const [x, z] of [[-8, -8], [6, -8], [-8, 6], [6, 6]]) {
        b.box(x, 0, z, 2, 5, 2, VOID_L);
        tinted(b, x, 5, z, 2, 3, 2);
        b.box(x, 8, z, 2, 1, 2, GOLD);
        b.box(x, 10, z, 2, 1, 2, PINK);
      }
      b.box(-4, 0, -4, 8, 1, 8, VOID);
      tinted(b, -3, 1, -3, 6, 1, 6);
      b.box(-2, 2, -2, 4, 2, 4, VOID_L);
      b.box(-1, 4, -1, 2, 3, 2, VIOLET);
      b.box(-2, 8, -2, 4, 3, 4, PINK);
      b.box(-1, 11, -1, 2, 6, 2, STARWHITE);
      b.box(-6, 0, -2, 1, 2, 4, VOID_L);
      b.box(5, 0, -2, 1, 2, 4, VOID_L);
  }
};

export const CAMP_GENS = { army, army_rebel: armyRebel, siege_camp: siegeCamp };
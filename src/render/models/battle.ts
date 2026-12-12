// Battlefield figures (tactical battles). Tiny chunky soldiers, all facing +X, three pose variants each:
//   0 = standing / ready, 1 = mid-stride (legs apart: alternating 0/1 reads as marching), 2 = striking / loosing.
// Tinted parts (tint = 1): tunic, shield, plume, saddle cloth, banner cloth — the realm colour of the regiment.
// Foot figures are ~4 voxels (0.25 tile) tall, horsemen ~5 voxels, kept to a few boxes (they are drawn by the thousand).
import type { ModelKind } from '../contract';
import type { VoxelBuilder } from './builder';
import type { Gen } from './kit';

export const CORPSE_VARIANTS = 5;

const SKIN = 0xe0b48c, SKIN2 = 0xb98560, STEEL = 0x9aa2ac, STEEL_D = 0x6c7480, HELM = 0xc4cad4;
const WOOD = 0x7a5230, WOOD_D = 0x5a3d26, LEATHER = 0x8a6a42, DARK = 0x3a3030, GOLD = 0xe0b848;

/** Two legs; pose 1 strides (one leg forward, one back). */
function legs(b: VoxelBuilder, p: number, col = DARK): void {
  if (p === 1) {
    b.box(0, 0, -1, 2, 1, 1, col);
    b.box(-2, 0, 0, 2, 1, 1, col);
  } else {
    b.box(-1, 0, -1, 2, 1, 1, col);
    b.box(-1, 0, 0, 2, 1, 1, col);
  }
}

/** Tunic (tinted) and head with a helmet; the face is a skin decal on the front. */
function torso(b: VoxelBuilder, o: { helm?: number; mail?: boolean } = {}): void {
  b.box(-1, 1, -1, 2, 2, 2, 0xffffff, 1);
  if (o.mail) b.box(-1, 2, -1, 2, 1, 2, STEEL_D);
  // no helmet colour given: a cloth cap in the realm colour (reads as the side from above)
  if (o.helm === undefined) b.box(-1, 3, -1, 2, 1, 2, 0xffdfa0, 0.93);
  else b.box(-1, 3, -1, 2, 1, 2, o.helm);
  b.decal('px', 1, -0.65, 3, 1.3, 0.68, SKIN);
  b.decal('nx', -1, -1, 1.65, 2, 0.36, LEATHER);
}

const infantry: Gen = (b, a) => {
  const p = a.variant;
  legs(b, p);
  torso(b);
  // large shield on the left side
  b.box(0, 1, -2, 2, 3, 1, 0xffffff, 1);
  b.box(1, 2, -2, 1, 1, 1, GOLD);
  // sword
  if (p === 2) {
    b.box(1, 2, 1, 5, 1, 1, STEEL);
    b.box(1, 1, 1, 1, 1, 1, LEATHER);
  } else {
    b.box(1, 2, 1, 1, 1, 1, LEATHER);
    b.box(1, 3, 1, 1, 3, 1, STEEL);
  }
};

const spear: Gen = (b, a) => {
  const p = a.variant;
  legs(b, p);
  torso(b, { helm: 0xb0a690 });
  b.box(1, 1, -1, 1, 2, 1, 0xffffff, 1); // small round shield in front
  if (p === 2) {
    // levelled
    b.box(-3, 2, 1, 8, 1, 1, WOOD);
    b.box(5, 2, 1, 1, 1, 1, 0xe6eaf0);
  } else {
    b.box(1, 0, 1, 1, 8, 1, WOOD);
    b.box(1, 8, 1, 1, 1, 1, 0xe6eaf0);
  }
};

const archer: Gen = (b, a) => {
  const p = a.variant;
  legs(b, p);
  b.box(-1, 1, -1, 2, 2, 2, 0xffffff, 1);
  b.box(-1, 3, -1, 2, 1, 2, 0x413439, 0.88); // hood
  b.box(-1, 4, 0, 1, 1, 1, 0x463b36, 0.73);
  b.decal('px', 1, -0.5, 3, 1, 0.55, SKIN);
  b.box(-2, 1, 0, 1, 3, 1, WOOD_D); // quiver
  if (p === 2) {
    // bow raised, arrow nocked
    b.box(2, 3, -1, 1, 5, 1, 0x6a4a2a);
    b.box(0, 4, 0, 3, 1, 1, 0xe8e0c8);
    b.box(1, 4, -1, 1, 1, 1, SKIN);
  } else {
    b.box(1, 0, -1, 1, 4, 1, 0x6a4a2a);
    b.box(0, 2, -1, 1, 1, 1, SKIN);
  }
};

const skirmisher: Gen = (b, a) => {
  const p = a.variant;
  legs(b, p, 0x5a4a38);
  b.box(-1, 1, -1, 2, 2, 2, 0xffffff, 0.85);
  b.box(-1, 3, -1, 2, 1, 2, 0x473b30, 0.82); // cloth cap
  b.decal('px', 1, -0.5, 3, 1, 0.55, SKIN);
  b.box(-2, 1, -1, 1, 2, 2, LEATHER); // satchel of javelins
  if (p === 2) {
    // javelin thrown forward
    b.box(0, 3, 1, 6, 1, 1, WOOD);
    b.box(6, 3, 1, 1, 1, 1, 0xe6eaf0);
  } else {
    b.box(1, 0, 1, 1, 6, 1, WOOD);
    b.box(1, 6, 1, 1, 1, 1, 0xe6eaf0);
    b.box(1, 1, -1, 1, 1, 1, LEATHER); // sling pouch
  }
};

const guard: Gen = (b, a) => {
  const p = a.variant;
  legs(b, p, 0x4a4650);
  torso(b, { helm: STEEL, mail: true });
  b.box(-1, 2, -2, 2, 1, 1, STEEL); // pauldrons
  b.box(-1, 2, 1, 2, 1, 1, STEEL);
  b.box(-1, 4, -1, 2, 1, 1, 0xffffff, 1); // plume crest
  b.box(-2, 4, -1, 1, 2, 1, 0xffffff, 1);
  b.box(0, 1, -3, 2, 4, 1, 0xffffff, 1); // kite shield
  b.box(0, 2, -3, 2, 1, 1, GOLD);
  if (p === 2) {
    b.box(1, 3, 1, 6, 1, 1, WOOD);
    b.box(6, 2, 1, 1, 3, 1, STEEL);
  } else {
    b.box(1, 0, 1, 1, 7, 1, WOOD);
    b.box(1, 6, 1, 2, 2, 1, STEEL); // halberd head
    b.box(1, 8, 1, 1, 1, 1, 0xe6eaf0);
  }
};

/** Horse body; (lift) raises it on longer legs. pose 1 = gallop stride. */
export function horse(b: VoxelBuilder, p: number, o: { coat?: number; lift?: number; cloth?: boolean } = {}): void {
  const coat = o.coat ?? 0x7a4a2a, lift = o.lift ?? 0;
  const mane = 0x2a1a12;
  const fz = p === 1 ? 1 : 0, rz = p === 1 ? -1 : 0;
  const lh = 1 + lift;
  b.box(2 + fz, 0, -1, 1, lh, 1, mane);
  b.box(2 + fz, 0, 0, 1, lh, 1, mane);
  b.box(-3 + rz, 0, -1, 1, lh, 1, mane);
  b.box(-3 + rz, 0, 0, 1, lh, 1, mane);
  b.box(-3, lh, -1, 6, 2, 2, coat);
  b.box(2, lh + 2, -1, 1, 2, 2, coat); // neck
  b.box(3, lh + 2, -1, 1, 1, 2, coat); // head
  b.box(2, lh + 4, -1, 1, 1, 2, mane); // mane tuft
  b.box(-4, lh + 1, 0, 1, 2, 1, mane); // tail
  if (o.cloth !== false) {
    b.box(-1, lh, -2, 2, 2, 1, 0xffffff, 1); // saddle cloth draping both flanks
    b.box(-1, lh, 1, 2, 2, 1, 0xffffff, 1);
  }
}

const cavalry: Gen = (b, a) => {
  const p = a.variant;
  horse(b, p);
  const y = 3;
  b.box(-1, y, -1, 2, 1, 2, 0xffffff, 1); // rider torso
  b.box(-1, y + 1, -1, 2, 1, 2, HELM);
  b.decal('px', 1, -0.5, y + 1, 1, 0.55, SKIN);
  b.box(-1, y - 0, 1, 1, 1, 1, STEEL_D);
  if (p === 2) {
    // couched lance
    b.box(-1, y, 1, 9, 1, 1, WOOD);
    b.box(8, y, 1, 1, 1, 1, 0xe6eaf0);
  } else {
    b.box(1, y, 1, 1, 7, 1, WOOD);
    b.box(1, y + 7, 1, 1, 1, 1, 0xe6eaf0);
    b.box(2, y + 5, 1, 1, 2, 1, 0xffffff, 1); // pennon
  }
};

const horseArcher: Gen = (b, a) => {
  const p = a.variant;
  horse(b, p, { coat: 0xb89868, cloth: true });
  const y = 3;
  b.box(-1, y, -1, 2, 1, 2, 0xffffff, 1);
  b.box(-1, y + 1, -1, 2, 1, 2, 0x6a4a2a); // fur cap
  b.decal('px', 1, -0.5, y + 1, 1, 0.55, SKIN);
  b.box(0, y + 2, -1, 1, 1, 1, 0xffffff, 1); // cap point
  b.box(-2, y, 0, 1, 2, 1, WOOD_D); // quiver
  if (p === 2) {
    b.box(2, y + 1, -1, 1, 5, 1, 0x6a4a2a);
    b.box(0, y + 2, 0, 3, 1, 1, 0xe8e0c8);
  } else {
    b.box(1, y - 1, -2, 1, 4, 1, 0x6a4a2a);
  }
};

const general: Gen = (b, a) => {
  const p = a.variant;
  horse(b, p, { coat: 0xe6e0d4, lift: 1, cloth: true });
  const y = 4;
  b.box(-1, y, -1, 2, 2, 2, STEEL); // cuirass
  b.box(-1, y + 1, -1, 2, 1, 2, 0xffffff, 0.8); // surcoat band
  b.box(-1, y + 2, -1, 2, 1, 2, GOLD);
  b.decal('px', 1, -0.5, y + 2, 1, 0.55, SKIN);
  b.box(-1, y + 3, -1, 2, 1, 2, 0xffffff, 1); // plume base
  b.box(-1, y + 4, 0, 1, 2, 1, 0xffffff, 1); // tall plume
  b.box(-2, y + 3, 0, 1, 1, 1, 0xffffff, 1);
  b.box(-2, y - 1, -1, 1, 4, 2, 0xffffff, 1); // cape
  b.box(-3, y - 1, -1, 1, 2, 2, 0xffffff, 1);
  if (p === 2) {
    b.box(1, y + 1, 1, 6, 1, 1, STEEL); // sword pointing the way
  } else {
    b.box(1, y, 1, 1, 4, 1, STEEL);
  }
};

const corpse: Gen = (b, a) => {
  const v = a.variant;
  if (v === 0) {
    // on the back
    b.decal('py', 0, -4, -2, 6, 4, 0x6a2a24);
    b.box(-2, 0, -1, 3, 1, 2, 0x8a8070, 0.4);
    b.box(1, 0, -1, 1, 1, 2, SKIN2);
    b.box(-4, 0, -1, 2, 1, 1, DARK);
    b.box(-4, 0, 0, 2, 1, 1, 0x4a4038);
    b.box(2, 0, 1, 3, 1, 1, STEEL_D);
  } else if (v === 1) {
    // face down, shield beside
    b.decal('py', 0, -3, -3, 5, 5, 0x6a2a24);
    b.box(-1, 0, -2, 2, 1, 3, 0x7a7466, 0.4);
    b.box(-1, 0, 1, 2, 1, 1, SKIN2);
    b.box(-1, 0, -4, 2, 1, 2, DARK);
    b.box(1, 0, -2, 2, 1, 2, 0xffffff, 0.8);
  } else {
    // fallen horse
    b.decal('py', 0, -4, -2, 8, 4, 0x6a2a24);
    b.box(-3, 0, -1, 5, 2, 2, 0x7a4a2a);
    b.box(2, 0, -1, 2, 1, 2, 0x7a4a2a);
    b.box(-1, 2, -1, 2, 1, 2, 0xffffff, 0.7);
    b.box(-4, 0, 0, 1, 1, 1, 0x2a1a12);
    b.box(0, 1, 2, 3, 1, 1, 0x3a2c22);
    b.box(-3, 1, -3, 3, 1, 1, 0x3a2c22);
  }
};

const regiment_banner: Gen = (b) => {
  b.box(0, 0, 0, 1, 12, 1, WOOD_D);
  b.box(-1, 11, -3, 2, 1, 6, GOLD);
  b.box(0, 12, 0, 1, 1, 1, 0xffe9a7);
  b.box(-1, 6, -3, 2, 5, 6, 0xffffff, 1);
  b.box(-1, 5, -3, 2, 1, 2, 0xffffff, 1);
  b.box(-1, 5, 1, 2, 1, 2, 0xffffff, 1);
  for (const face of ['px', 'nx'] as const) {
    const x = face === "px" ? 1 : -1;
    b.decal(face, x, -1.7, 8, 3.4, 1, 0xffe6a0);
    b.decal(face, x, -0.5, 7, 1, 3, 0xffe6a0);
  }
};

const arrow: Gen = (b) => {
  // A narrow streak with pale ends stays readable across trees and roofs.
  b.box(-3, 0, 0, 5, 1, 1, 0x513525);
  b.box(-4, 0, 0, 1, 1, 1, 0xe4d3a8);
  b.box(2, 0, 0, 1, 1, 1, 0xd1d8de);
};

export const BATTLE_GENS: Partial<Record<ModelKind, Gen>> = {
  soldier_infantry: infantry,
  soldier_spear: spear,
  soldier_archer: archer,
  soldier_skirmisher: skirmisher,
  soldier_cavalry: cavalry,
  soldier_horse_archer: horseArcher,
  soldier_guard: guard,
  soldier_general: general,
  corpse,
  regiment_banner,
  arrow,
};

export const BATTLE_VARIANTS: Partial<Record<ModelKind, number>> = {
  soldier_infantry: 3, soldier_spear: 3, soldier_archer: 3, soldier_skirmisher: 3, soldier_cavalry: 3,
  soldier_horse_archer: 3, soldier_guard: 3, soldier_general: 3,
  // 0/1 fallen men, 2 fallen horse or heavy vehicle, 3 light vehicle or aircraft, 4 gun battery or walker.
  // The classic age only has 0..2 (3 and 4 repeat the fallen horse).
  corpse: CORPSE_VARIANTS,
};

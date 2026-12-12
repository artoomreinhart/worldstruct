// At atlas scale a tree is only a few pixels wide. Build its canopy, trunk and colour bands
// directly, so distant forests don't depend on sampling thousands of subpixel leaves.
import type { ModelKind, ModelSpec } from '../contract';
import { VoxelBuilder } from './builder';
import { kitFor } from './kits';

const trees: Partial<Record<ModelKind, [number, number, number, number]>> = {
  tree_oak: [0x39783a, 0x76ae43, 8, 10],
  tree_jungle: [0x176241, 0x42984a, 10, 14],
  tree_pine: [0x195943, 0x458858, 6, 14],
  tree_palm: [0x438437, 0x8fbe43, 8, 11],
  tree_savanna: [0x657830, 0x9ca53c, 11, 9],
  tree_dead: [0x715236, 0x906942, 3, 9],
  cactus: [0x568739, 0x80af4c, 3, 8],
  bush: [0x408137, 0x80b446, 6, 5],
  reeds: [0x65873c, 0x96a54b, 5, 5],
  rock: [0x727379, 0x989697, 5, 4],
  boulder_snow: [0x848a98, 0xe3eff9, 6, 5],
};

export function isPlantOrRock(kind: ModelKind): boolean {
  return trees[kind] !== undefined;
}

/** Constrain variations that read identically at this scale to a single instance batch. */
export function distantKey(p: ModelSpec): string {
  if (trees[p.kind]) return p.kind;
  if (p.kind === 'farm') return 'farm' + ((p.variant ?? 0) % 3);
  if (p.kind === 'pasture' || p.kind === 'ruin' || p.kind === 'banner') return p.kind;
  const form = p.kind === 'house' ? 'home' : isLandmark(p.kind) ? 'spire' : 'hall';
  return [form, p.age || p.style, p.level ?? 0].join('.');
}

function isLandmark(kind: ModelKind): boolean {
  return kind === 'temple' || kind === 'palace' || kind === 'monument' || kind === 'tower' || kind === 'holy_site';
}

export function distantModel(p: ModelSpec) {
  const b = new VoxelBuilder();
  const tree = trees[p.kind];
  if (tree) {
    const [low, high, w, h] = tree;
    const base = p.kind === 'tree_savanna' || p.kind === 'tree_palm' ? h - 4 : h > 6 ? 3 : 0;
    if (base) b.cbox(0, 0, 0, 2, base, 2, 0x664931);
    const cap = Math.ceil((h - base) * 0.43);
    b.cbox(0, base, 0, w, h - base - cap, w, low);
    b.cbox(0, h - cap, 0, Math.max(2, w - 2), cap, Math.max(2, w - 2), high);
  } else if (p.kind === 'farm' || p.kind === 'pasture') {
    const crop = p.kind === 'pasture' ? 0x9caf58 : [0xe4b954, 0x84ab41, 0xa5604b][(p.variant ?? 0) % 3];
    b.cbox(0, 0, 0, 14, 2, 14, crop);
    b.cbox(4, 2, 4, 5, 4, 5, 0xb38156);
  } else if (p.kind === 'ruin') {
    b.cbox(0, 0, 0, 10, 3, 7, 0x756659);
  } else if (p.kind === 'banner') {
    b.cbox(0, 0, 0, 1, 18, 1, 0x523c32);
    b.box(0, 12, 0, 7, 6, 1, 0xffffff, 1);
  } else {
    const style = kitFor(p.style ?? 'timber');
    const age = p.age ?? 0;
    const level = Math.min(3, p.level ?? 0);
    const tall = isLandmark(p.kind);
    const h = (tall ? 12 : p.kind === 'house' ? 5 : 7) + level * (age >= 2 ? 5 : 2);
    const wall = [style.wall, 0xc17754, 0xcdd6dd, 0x628ea4, 0xb0d2d1, 0x746e9d][age];
    const roof = [style.roof, 0x735857, 0x767b80, 0x3d6481, 0x34dfd8, 0xb570f6][age];
    b.cbox(0, 0, 0, 10, h, 9, wall);
    b.cbox(0, h, 0, 12, 3, 11, roof, 0.55);
    if (tall || !age) b.cbox(0, h + 3, 0, tall ? 5 : 8, tall ? 6 : 2, 5, roof, 0.38);
  }
  return b.build();
}


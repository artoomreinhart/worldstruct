// Tiny voxel animals and props, all facing +X. (x, z) = rear-left corner of the footprint, y = base.
import type { VoxelBuilder } from './builder';

export function sheep(b: VoxelBuilder, x: number, z: number, y = 0, wool = 0xf2efe6): void {
  b.box(x + 0, y, z, 1, 1, 1, 0x3a3636);
  b.box(x + 3, y, z, 1, 1, 1, 0x3a3636);
  b.box(x + 0, y, z + 1, 1, 1, 1, 0x3a3636);
  b.box(x + 3, y, z + 1, 1, 1, 1, 0x3a3636);
  b.box(x, y + 1, z, 4, 2, 2, wool);
  b.box(x + 4, y + 2, z, 1, 1, 2, 0x3a3636);
}

export function cow(b: VoxelBuilder, x: number, z: number, y = 0, col = 0x6b4a2e, patch = 0xf0e8d8): void {
  for (const [lx, lz] of [[0, 0], [4, 0], [0, 2], [4, 2]]) b.box(x + lx, y, z + lz, 1, 1, 1, 0x3a2c22);
  b.box(x, y + 1, z, 5, 2, 3, col);
  b.box(x + 1, y + 3, z, 2, 1, 3, patch); // white back patch (reads as pixel texture)
  b.box(x + 5, y + 2, z + 1, 2, 2, 1, col);
  b.box(x + 6, y + 4, z, 1, 1, 1, 0xefe6cc);
  b.box(x + 6, y + 4, z + 2, 1, 1, 1, 0xefe6cc);
  b.box(x - 1, y + 2, z + 1, 1, 2, 1, 0x3a2c22);
}

export function deer(b: VoxelBuilder, x: number, z: number, y = 0, antlers = true): void {
  for (const [lx, lz] of [[0, 0], [3, 0], [0, 1], [3, 1]]) b.box(x + lx, y, z + lz, 1, 2, 1, 0x6a4a30);
  b.box(x, y + 2, z, 4, 2, 2, 0xb07a40);
  b.box(x + 1, y + 2, z, 2, 1, 2, 0xe8d8b8);
  b.box(x + 3, y + 4, z, 1, 2, 1, 0xb07a40);
  b.box(x + 4, y + 5, z, 1, 1, 1, 0xb88850);
  if (antlers) {
    b.box(x + 3, y + 6, z, 1, 2, 1, 0xe8e0c8);
    b.box(x + 4, y + 7, z, 1, 1, 1, 0xe8e0c8);
    b.box(x + 2, y + 7, z, 1, 1, 1, 0xe8e0c8);
  }
  b.box(x - 1, y + 3, z, 1, 1, 1, 0xf2e8d0);
}

export function horse(b: VoxelBuilder, x: number, z: number, y = 0, col = 0x7a4a2a, mane = 0x2a1a12): void {
  for (const [lx, lz] of [[0, 0], [4, 0], [0, 1], [4, 1]]) b.box(x + lx, y, z + lz, 1, 2, 1, mane);
  b.box(x, y + 2, z, 5, 2, 2, col);
  b.box(x + 4, y + 4, z, 1, 2, 2, col);
  b.box(x + 5, y + 5, z, 2, 1, 2, col);
  b.box(x + 4, y + 6, z + 0, 1, 1, 2, mane);
  b.box(x - 1, y + 3, z, 1, 2, 1, mane);
}

export function camel(b: VoxelBuilder, x: number, z: number, y = 0, col = 0xc79a5a): void {
  for (const [lx, lz] of [[0, 0], [4, 0], [0, 1], [4, 1]]) b.box(x + lx, y, z + lz, 1, 2, 1, 0x8a6a3a);
  b.box(x, y + 2, z, 5, 2, 2, col);
  b.box(x + 2, y + 4, z, 1, 1, 2, col); // hump
  b.box(x + 4, y + 4, z, 1, 2, 1, col);
  b.box(x + 5, y + 5, z, 2, 1, 1, col);
  b.box(x - 1, y + 3, z, 1, 1, 1, 0x8a6a3a);
}

export function bison(b: VoxelBuilder, x: number, z: number, y = 0): void {
  for (const [lx, lz] of [[0, 0], [4, 0], [0, 2], [4, 2]]) b.box(x + lx, y, z + lz, 1, 1, 1, 0x2a1d14);
  b.box(x, y + 1, z, 5, 2, 3, 0x4a3322);
  b.box(x + 2, y + 3, z, 3, 1, 3, 0x3a2818); // hump
  b.box(x + 5, y + 1, z, 2, 2, 3, 0x2e2016);
  b.box(x + 6, y + 3, z, 1, 1, 1, 0xe0d8c0);
  b.box(x + 6, y + 3, z + 2, 1, 1, 1, 0xe0d8c0);
}

export function mammoth(b: VoxelBuilder, x: number, z: number, y = 0, col = 0x7a5a44, fur = 0x5a3e2e): void {
  for (const [lx, lz] of [[0, 0], [5, 0], [0, 3], [5, 3]]) b.box(x + lx, y, z + lz, 2, 2, 1, fur);
  b.box(x, y + 2, z, 7, 4, 4, col);
  b.box(x + 1, y + 6, z, 4, 1, 4, fur);
  b.box(x + 7, y + 2, z + 1, 2, 4, 2, col); // head
  b.box(x + 9, y + 0, z + 1, 1, 4, 2, col); // trunk
  b.box(x + 8, y + 1, z, 2, 1, 1, 0xf0e8d0); // tusks
  b.box(x + 8, y + 1, z + 3, 2, 1, 1, 0xf0e8d0);
  b.box(x + 6, y + 4, z - 1, 1, 2, 1, fur);
  b.box(x + 6, y + 4, z + 4, 1, 2, 1, fur);
  b.box(x - 1, y + 4, z + 1, 1, 2, 1, fur);
}

export function wolf(b: VoxelBuilder, x: number, z: number, y = 0, col = 0x8a8c94): void {
  for (const [lx, lz] of [[0, 0], [3, 0], [0, 1], [3, 1]]) b.box(x + lx, y, z + lz, 1, 1, 1, 0x4a4c52);
  b.box(x, y + 1, z, 4, 2, 2, col);
  b.box(x + 4, y + 2, z, 2, 1, 2, col);
  b.box(x + 5, y + 3, z, 1, 1, 1, 0x4a4c52);
  b.box(x + 4, y + 3, z + 1, 1, 1, 1, 0x4a4c52);
  b.box(x + 5, y + 2, z, 1, 1, 1, 0x222222);
  b.box(x - 1, y + 2, z, 1, 2, 1, 0x4a4c52);
}

export function bear(b: VoxelBuilder, x: number, z: number, y = 0, col = 0x5a3a24): void {
  for (const [lx, lz] of [[0, 0], [4, 0], [0, 2], [4, 2]]) b.box(x + lx, y, z + lz, 1, 2, 1, 0x3a2416);
  b.box(x, y + 2, z, 5, 3, 3, col);
  b.box(x + 1, y + 5, z, 3, 1, 3, 0x6b4630);
  b.box(x + 5, y + 2, z, 2, 3, 3, col);
  b.box(x + 7, y + 2, z + 1, 1, 1, 1, 0xc8a070);
  b.box(x + 5, y + 5, z, 1, 1, 1, 0x3a2416);
  b.box(x + 5, y + 5, z + 2, 1, 1, 1, 0x3a2416);
}

export function bigcat(b: VoxelBuilder, x: number, z: number, y = 0, col = 0xdd9a3a, stripe = 0x3a2a1a): void {
  for (const [lx, lz] of [[0, 0], [4, 0], [0, 1], [4, 1]]) b.box(x + lx, y, z + lz, 1, 1, 1, stripe);
  b.box(x, y + 1, z, 5, 2, 2, col);
  b.box(x + 1, y + 3, z, 1, 1, 2, stripe);
  b.box(x + 3, y + 3, z, 1, 1, 2, stripe);
  b.box(x + 5, y + 2, z, 2, 2, 2, col);
  b.box(x + 5, y + 4, z, 1, 1, 1, stripe);
  b.box(x + 5, y + 4, z + 1, 1, 1, 1, stripe);
  b.box(x - 1, y + 2, z, 1, 1, 1, col);
  b.box(x - 2, y + 3, z, 1, 1, 1, stripe);
  b.box(x - 3, y + 3, z, 1, 1, 1, col);
}

export function haystack(b: VoxelBuilder, cx: number, cz: number, y = 0, r = 2): void {
  b.box(cx - r, y, cz - r, 2 * r, 2, 2 * r, 0xd8b44a);
  b.box(cx - r + 1, y + 2, cz - r + 1, 2 * r - 2, 1, 2 * r - 2, 0xe6c764);
  if (r >= 3) b.box(cx - 1, y + 3, cz - 1, 2, 1, 2, 0xd8b44a);
}

export function crate(b: VoxelBuilder, x: number, z: number, y = 0, col = 0xa07a46, size = 2): void {
  b.box(x, y, z, size, size, size, col);
  b.decal('py', y + size, x, z, size, 1, 0x7a5a30);
  b.decal('pz', z + size, x, y + size - 1, size, 1, 0x7a5a30);
}

export function barrel(b: VoxelBuilder, x: number, z: number, y = 0, col = 0x8a5a30): void {
  b.box(x, y, z, 2, 2, 2, col);
  b.decal('pz', z + 2, x, y + 1, 2, 1, 0x4a3320);
  b.decal('px', x + 2, z, y + 1, 2, 1, 0x4a3320);
}

export function sack(b: VoxelBuilder, x: number, z: number, y = 0, col = 0xd8c8a0): void {
  b.box(x, y, z, 2, 2, 2, col);
  b.box(x, y + 2, z, 1, 1, 1, col);
}
